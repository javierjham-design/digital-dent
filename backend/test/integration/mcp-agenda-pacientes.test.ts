import { describe, it, expect, beforeAll } from 'vitest'
import request from 'supertest'
import type { Express } from 'express'
import { seedDosClinicas, PASSWORD, type TenantFixture } from './seed'
import { tenantClient } from './tenant-test'
import { addDaysYmd, todayYmd, wallClockToUtc } from '@/lib/tz'

// Conector de Claude: agenda y pacientes, contra Postgres real y por la misma URL que pega
// el dueño en Claude. Lo que importa: horas en la zona de la clínica, la ficha clínica
// FUERA, la consulta registrada en el historial y nada de otra clínica.
let app: Express
let A: TenantFixture
let B: TenantFixture
let jwt = ''
let apiKey = ''
let pacienteId = ''
const TZ = 'America/Santiago'
const manana = addDaysYmd(todayYmd(TZ), 1)

const post = (url: string, body: object) => request(app).post(`/api/v1${url}`).set('Authorization', `Bearer ${jwt}`).send(body)
let n = 0
async function tool(name: string, args: object = {}) {
  const r = await request(app).post(`/api/v1/mcp/${apiKey}`).send({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } })
  expect(r.status).toBe(200)
  const res = r.body.result as { isError?: boolean; content: { text: string }[] }
  return { error: res.isError === true, text: res.content[0].text, json: () => JSON.parse(res.content[0].text) }
}

beforeAll(async () => {
  const seeded = await seedDosClinicas()
  A = seeded.A
  B = seeded.B
  const { createApp } = await import('@/app')
  app = createApp()
  const login = await request(app).post('/api/v1/auth/login').send({ slug: A.slug, username: 'admin', password: PASSWORD })
  jwt = login.body.token
  apiKey = (await post('/crm/api-key/rotate', {})).body.apiKey

  const db = tenantClient(A.dbName)
  const doc = await db.user.create({ data: { name: 'Ada Agenda', titulo: 'Dra.', role: 'doctor', activo: true, email: 'ada-mcp@x.cl', password: 'x' } })
  await db.horarioDoctor.createMany({ data: [0, 1, 2, 3, 4, 5, 6].map((diaSemana) => ({ doctorId: doc.id, diaSemana, horaInicio: '09:00', horaFin: '13:00', activo: true, recesoActivo: false, sobrecupoActivo: false })) })
  const pac = await db.paciente.create({
    data: {
      nombre: 'Martín', apellido: 'Núñez', rut: '12.345.678-5', telefono: '+56 9 8765 4321', email: 'martin@test.cl',
      prevision: 'FONASA', alergias: 'Penicilina', antecedentes: 'Hipertensión arterial', activo: true,
    },
  })
  pacienteId = pac.id
  await db.cita.create({ data: { pacienteId, doctorId: doc.id, fecha: wallClockToUtc(manana, '10:00', TZ), duracion: 30, estado: 'PENDIENTE', tipo: 'CONSULTA', notas: 'Evaluación implantes' } })
  await db.cita.create({ data: { pacienteId, doctorId: doc.id, fecha: wallClockToUtc(manana, '11:00', TZ), duracion: 30, estado: 'CANCELADA' } })
  await db.comentarioAdministrativo.create({ data: { pacienteId, autorNombre: 'Recepción', texto: 'Prefiere que lo llamen en la tarde' } })
  const prest = await post('/prestaciones', { nombre: 'Implante MCP', precio: 800000 })
  const plan = await post('/planes-tratamiento', { pacienteId, doctorTitularId: doc.id })
  await post('/tratamientos', { pacienteId, prestacionId: prest.body.id, planId: plan.body.id, precio: 800000 })
})

describe('conector de Claude: agenda', () => {
  it('ver_agenda devuelve la cita en hora de Chile, sin las canceladas salvo que se pidan', async () => {
    const r = (await tool('ver_agenda', { desde: manana })).json()
    expect(r.total).toBe(1)
    expect(r.canceladas_no_listadas).toBe(1)
    const c = r.citas[0]
    expect(c).toMatchObject({ dia: manana, hora: '10:00', hora_fin: '10:30', estado: 'Agendada', profesional: 'Dra. Ada Agenda', notas: 'Evaluación implantes' })
    expect(c.paciente).toMatchObject({ id: pacienteId, nombre: 'Martín Núñez', telefono: '+56 9 8765 4321' })

    const todas = (await tool('ver_agenda', { desde: manana, incluir_canceladas: true })).json()
    expect(todas.citas.map((x: { estado: string }) => x.estado)).toEqual(['Agendada', 'Cancelada'])
  })

  it('un profesional que no existe responde con la lista de los que hay; un rango enorme se rechaza', async () => {
    const r = await tool('ver_agenda', { profesional: 'Zoila' })
    expect(r.error).toBe(true)
    expect(r.text).toContain('Dra. Ada Agenda')
    const largo = await tool('ver_agenda', { desde: '2026-01-01', hasta: '2026-06-30' })
    expect(largo.error).toBe(true)
    expect(largo.text).toContain('31 días')
  })

  it('horas_disponibles descuenta la cita y no la cancelada', async () => {
    const r = (await tool('horas_disponibles', { desde: manana, profesional: 'ada' })).json()
    expect(r.duracion_min).toBe(30)
    expect(r.profesionales).toHaveLength(1)
    expect(r.profesionales[0].dias).toEqual([{ dia: manana, dia_semana: expect.any(String), tramos: ['09:00–10:00', '10:30–13:00'] }])
  })
})

describe('conector de Claude: pacientes', () => {
  it('buscar_pacientes encuentra por nombre sin tildes, RUT sin puntos y teléfono sin prefijo', async () => {
    for (const q of ['martin nunez', '12345678', '987654321']) {
      const r = (await tool('buscar_pacientes', { q })).json()
      expect(r.pacientes.map((p: { id: string }) => p.id), q).toContain(pacienteId)
    }
    const r = (await tool('buscar_pacientes', { q: 'Núñez' })).json()
    expect(r.pacientes[0]).toMatchObject({ documento: '12.345.678-5', prevision: 'FONASA', proxima_cita: `${manana} 10:00 con Dra. Ada Agenda` })
  })

  it('ver_paciente trae citas, plan y comentarios, pero NO la ficha clínica', async () => {
    const r = await tool('ver_paciente', { id: pacienteId })
    expect(r.error).toBe(false)
    const p = r.json()
    expect(p.nombre).toBe('Martín Núñez')
    expect(p.citas.proximas[0]).toMatchObject({ dia: manana, hora: '10:00', estado: 'Agendada' })
    expect(p.planes[0]).toMatchObject({ total: 800000, abonado: 0, saldo: 800000 })
    expect(p.planes[0].acciones[0]).toMatchObject({ prestacion: 'Implante MCP', valor: 800000 })
    expect(p.comentarios_administrativos[0].texto).toBe('Prefiere que lo llamen en la tarde')
    // Ni el campo ni el valor: el texto completo que recibe Claude no los menciona.
    expect(r.text).not.toContain('Penicilina')
    expect(r.text).not.toContain('Hipertensión')
  })

  it('la consulta queda en el historial del paciente, una vez por rato', async () => {
    await tool('ver_paciente', { id: pacienteId })
    const db = tenantClient(A.dbName)
    const accesos = await db.auditLog.findMany({ where: { pacienteId, accion: 'ACCESO' } })
    expect(accesos).toHaveLength(1)
    expect(accesos[0].userNombre).toBe('Claude (conector)')
  })

  it('un paciente de otra clínica no existe para esta key', async () => {
    const r = await tool('ver_paciente', { id: B.pacienteId })
    expect(r.error).toBe(true)
    expect(r.text).toContain('Paciente no encontrado')
    const b = (await tool('buscar_pacientes', { q: `Paciente` })).json()
    expect(b.pacientes.map((p: { id: string }) => p.id)).not.toContain(B.pacienteId)
  })
})
