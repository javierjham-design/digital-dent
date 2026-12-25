import { describe, it, expect, beforeAll } from 'vitest'
import request from 'supertest'
import type { Express } from 'express'
import { seedDosClinicas, PASSWORD, type TenantFixture } from './seed'
import { tenantClient } from './tenant-test'

// Plazo y piezas del Formulario Instantáneo de Meta como columnas del CRM: se derivan de
// camposExtra al ingresar, el reingreso actualiza el plazo sin pisar lo que recepción escribió,
// la fusión de duplicados las conserva y el listado filtra por plazo en el servidor.
const PLAZO = '¿cuándo_te_gustaría_realizar_el_tratamiento?'
const PLAZO_V2 = '¿para_cuándo_te_gustaría_realizarte_el_tratamiento?'
const PIEZAS = '¿cuántas_piezas_necesitas_reemplazar?'
const MOLESTIA = '¿qué_es_lo_que_más_te_molesta_hoy?'
const FORM = '1186112917718146'

let A: TenantFixture
let app: Express
let token = ''
const auth = () => ({ Authorization: `Bearer ${token}` })
const db = () => tenantClient(A.dbName)
const svc = () => import('@/services/crm.service')
const leer = (id: string) => db().lead.findUnique({ where: { id }, include: { notas: true } })

beforeAll(async () => {
  A = (await seedDosClinicas()).A
  const { createApp } = await import('@/app')
  app = createApp()
  const login = await request(app).post('/api/v1/auth/login').send({ slug: A.slug, username: 'admin', password: PASSWORD })
  token = login.body.token
})

describe('ingesta del formulario de Meta', () => {
  it('lead nuevo: guarda plazo y piezas, y la respuesta cruda sigue en camposExtra', async () => {
    const { ingestarLeadMeta } = await svc()
    const extra = JSON.stringify({ [PIEZAS]: '2_a_3_piezas', [PLAZO]: 'lo_antes_posible' })
    const r = await ingestarLeadMeta(db(), { nombre: 'Nueva', apellido: 'Implante', telefono: '+56910000001', leadgenId: 'lg-plazo-1', formId: FORM, camposExtra: extra })
    const lead = await leer(r.lead!.id)
    expect(lead?.plazoTratamiento).toBe('INMEDIATO')
    expect(lead?.piezasReemplazar).toBe('2 a 3 piezas')
    expect(lead?.camposExtra).toBe(extra)
  })

  it('lead de prótesis: ambas columnas vacías y su respuesta intacta', async () => {
    const { ingestarLeadMeta } = await svc()
    const extra = JSON.stringify({ [MOLESTIA]: 'se_me_mueve_la_prótesis' })
    const r = await ingestarLeadMeta(db(), { nombre: 'Protesis', apellido: 'Lead', telefono: '+56910000002', leadgenId: 'lg-plazo-2', formId: '915928751133277', camposExtra: extra })
    const lead = await leer(r.lead!.id)
    expect(lead?.plazoTratamiento).toBeNull()
    expect(lead?.piezasReemplazar).toBeNull()
    expect(JSON.parse(lead!.camposExtra!)).toEqual({ [MOLESTIA]: 'se_me_mueve_la_prótesis' })
  })

  it('reingreso: el plazo pasa a la respuesta más reciente y las piezas automáticas se actualizan', async () => {
    const { ingestarLeadMeta } = await svc()
    const base = { nombre: 'Vuelve', apellido: 'Pronto', telefono: '+56910000003', formId: FORM }
    const r1 = await ingestarLeadMeta(db(), { ...base, leadgenId: 'lg-plazo-3a', camposExtra: JSON.stringify({ [PIEZAS]: '1_pieza', [PLAZO]: 'solo_estoy_consultando' }) })
    const r2 = await ingestarLeadMeta(db(), { ...base, leadgenId: 'lg-plazo-3b', camposExtra: JSON.stringify({ [PIEZAS]: '4_o_más_piezas', [PLAZO_V2]: 'lo_antes_posible' }) })
    expect(r2.lead?.id).toBe(r1.lead?.id)
    const lead = await leer(r1.lead!.id)
    expect(lead?.plazoTratamiento).toBe('INMEDIATO')
    expect(lead?.piezasReemplazar).toBe('4 o más piezas')
  })

  it('reingreso: respeta las piezas que recepción editó a mano', async () => {
    const { ingestarLeadMeta, actualizarLead } = await svc()
    const base = { nombre: 'Editado', apellido: 'Amano', telefono: '+56910000004', formId: FORM }
    const r1 = await ingestarLeadMeta(db(), { ...base, leadgenId: 'lg-plazo-4a', camposExtra: JSON.stringify({ [PIEZAS]: 'no_estoy_seguro', [PLAZO]: 'dentro_de_1_o_2_meses' }) })
    await actualizarLead(db(), { sub: A.adminId, role: 'admin' } as never, r1.lead!.id, { piezasReemplazar: '3 (16, 26 y 36) según radiografía' })
    await ingestarLeadMeta(db(), { ...base, leadgenId: 'lg-plazo-4b', camposExtra: JSON.stringify({ [PIEZAS]: '1_pieza', [PLAZO]: 'lo_antes_posible' }) })
    const lead = await leer(r1.lead!.id)
    expect(lead?.piezasReemplazar).toBe('3 (16, 26 y 36) según radiografía')
    expect(lead?.plazoTratamiento).toBe('INMEDIATO')
  })

  it('reingreso sin la pregunta de plazo: conserva el plazo que tenía', async () => {
    const { ingestarLeadMeta } = await svc()
    const base = { nombre: 'Sin', apellido: 'Plazo', telefono: '+56910000005', formId: FORM }
    const r1 = await ingestarLeadMeta(db(), { ...base, leadgenId: 'lg-plazo-5a', camposExtra: JSON.stringify({ [PLAZO]: 'dentro_de_1_o_2_meses' }) })
    await ingestarLeadMeta(db(), { ...base, leadgenId: 'lg-plazo-5b', camposExtra: JSON.stringify({ [MOLESTIA]: 'el_dolor' }) })
    expect((await leer(r1.lead!.id))?.plazoTratamiento).toBe('PROXIMOS_MESES')
  })
})

describe('fusión de duplicados', () => {
  it('el registro que queda conserva las respuestas y completa las columnas vacías', async () => {
    const { crearLead, fusionarLeadsDuplicados } = await svc()
    const tel = '+56910000006'
    const canonico = await crearLead(db(), {
      nombre: 'Fusion', apellido: 'Uno', telefono: tel, origen: 'META_FORM', leadgenId: 'lg-fus-1',
      camposExtra: JSON.stringify({ [PIEZAS]: '1_pieza' }), piezasReemplazar: '1 pieza',
    }, { emitirMeta: false })
    const dup = await crearLead(db(), {
      nombre: 'Fusion', apellido: 'Uno', telefono: tel, origen: 'FORMULARIO',
      camposExtra: JSON.stringify({ [PIEZAS]: '2_a_3_piezas', [PLAZO]: 'lo_antes_posible' }),
    }, { emitirMeta: false })
    await db().lead.update({ where: { id: canonico.id }, data: { ultimoIngresoAt: new Date('2026-12-01T12:00:00Z') } })
    await db().lead.update({ where: { id: dup.id }, data: { ultimoIngresoAt: new Date('2026-12-20T12:00:00Z') } })

    await fusionarLeadsDuplicados(db())
    expect(await db().lead.findUnique({ where: { id: dup.id } })).toBeNull()
    const lead = await leer(canonico.id)
    expect(JSON.parse(lead!.camposExtra!)).toEqual({ [PIEZAS]: '2_a_3_piezas', [PLAZO]: 'lo_antes_posible' }) // gana la más reciente
    expect(lead?.plazoTratamiento).toBe('INMEDIATO')  // estaba vacío → se completa
    expect(lead?.piezasReemplazar).toBe('1 pieza')    // ya tenía dato → no se pisa
  })
})

describe('API: filtro por plazo y edición', () => {
  it('GET /crm/leads?plazo filtra en el servidor y se combina con estado', async () => {
    const { crearLead, actualizarLead } = await svc()
    const nuevo = await crearLead(db(), { nombre: 'Filtro', apellido: 'Nuevo', telefono: '+56910000101', plazoTratamiento: 'INMEDIATO' }, { emitirMeta: false })
    const contactado = await crearLead(db(), { nombre: 'Filtro', apellido: 'Contactado', telefono: '+56910000102', plazoTratamiento: 'INMEDIATO' }, { emitirMeta: false })
    await actualizarLead(db(), { sub: A.adminId, role: 'admin' } as never, contactado.id, { estado: 'CONTACTADO' })
    const otroPlazo = await crearLead(db(), { nombre: 'Filtro', apellido: 'Consultando', telefono: '+56910000103', plazoTratamiento: 'CONSULTANDO' }, { emitirMeta: false })

    const ids = async (qs: string) => {
      const r = await request(app).get(`/api/v1/crm/leads${qs}`).set(auth())
      expect(r.status).toBe(200)
      return (r.body as { id: string; plazoTratamiento: string | null }[]).map((l) => l.id)
    }
    const inmediatos = await ids('?plazo=INMEDIATO')
    expect(inmediatos).toEqual(expect.arrayContaining([nuevo.id, contactado.id]))
    expect(inmediatos).not.toContain(otroPlazo.id)
    expect(await ids('?plazo=INMEDIATO&estado=NUEVO')).toEqual(expect.arrayContaining([nuevo.id]))
    expect(await ids('?plazo=INMEDIATO&estado=NUEVO')).not.toContain(contactado.id)
    // Un valor desconocido se ignora (no vacía el listado).
    expect(await ids('?plazo=CUALQUIERA')).toEqual(expect.arrayContaining([nuevo.id, contactado.id, otroPlazo.id]))
  })

  it('PATCH /crm/leads/:id valida el plazo: tres valores o null', async () => {
    const { crearLead } = await svc()
    const l = await crearLead(db(), { nombre: 'Patch', apellido: 'Plazo', telefono: '+56910000201' }, { emitirMeta: false })
    const patch = (body: object) => request(app).patch(`/api/v1/crm/leads/${l.id}`).set(auth()).send(body)

    expect((await patch({ plazoTratamiento: 'PROXIMOS_MESES' })).status).toBe(200)
    expect((await leer(l.id))?.plazoTratamiento).toBe('PROXIMOS_MESES')
    const malo = await patch({ plazoTratamiento: 'MAÑANA' })
    expect(malo.status).toBe(400)
    expect((await leer(l.id))?.plazoTratamiento).toBe('PROXIMOS_MESES')
    expect((await patch({ plazoTratamiento: null })).status).toBe(200)
    expect((await leer(l.id))?.plazoTratamiento).toBeNull()
  })
})

describe('backfill de leads que ya estaban', () => {
  it('simula sin escribir y, con apply, llena solo columnas vacías sin tocar estado, gestión ni notas', async () => {
    const { backfillRespuestasLead } = await import('@/services/backfill-respuestas-lead.service')
    await db().leadNota.deleteMany()
    await db().lead.deleteMany()
    const crear = (apellido: string, extra: object | string | null, data: Record<string, unknown> = {}) => db().lead.create({
      data: { nombre: 'Viejo', apellido, estado: 'CONTACTADO', camposExtra: extra == null ? null : typeof extra === 'string' ? extra : JSON.stringify(extra), ultimaGestionAt: new Date('2026-12-18T15:00:00Z'), ...data },
    })
    const vacio = await crear('Vacio', { [PIEZAS]: 'toda_la_arcada', [PLAZO]: 'lo_antes_posible' })
    const editado = await crear('Editado', { [PIEZAS]: '1_pieza', [PLAZO]: 'dentro_de_1_o_2_meses' }, { piezasReemplazar: 'Dos molares', plazoTratamiento: 'INMEDIATO' })
    await crear('Protesis', { [MOLESTIA]: 'se_me_mueve' })
    await crear('Raro', { [PLAZO]: 'en_las_próximas_semanas' })
    await crear('Roto', '{no es json')
    await crear('SinRespuestas', null)

    const sim = await backfillRespuestasLead(db(), { apply: false })
    expect(sim).toMatchObject({
      modo: 'SIMULACIÓN', leadsTotales: 6, leadsConRespuestas: 4, conRespuestaDePlazo: 3, conRespuestaDePiezas: 2,
      llenaria: { plazoTratamiento: 1, piezasReemplazar: 1 },
      porValor: { plazoTratamiento: { INMEDIATO: 1 }, piezasReemplazar: { 'Toda la arcada': 1 } },
      yaTenianDato: { plazoTratamiento: 1, piezasReemplazar: 1 },
      noReconocidas: { respuestasDePlazo: { 'en_las_próximas_semanas': 1 }, preguntasSinColumna: { [MOLESTIA]: 1 } },
    })
    expect(sim.escritos).toBeUndefined()
    expect((await leer(vacio.id))?.plazoTratamiento).toBeNull() // la simulación no escribe

    const ap = await backfillRespuestasLead(db(), { apply: true })
    expect(ap.escritos).toEqual({ plazoTratamiento: 1, piezasReemplazar: 1 })
    const v = await leer(vacio.id)
    expect(v).toMatchObject({ plazoTratamiento: 'INMEDIATO', piezasReemplazar: 'Toda la arcada', estado: 'CONTACTADO' })
    expect(v?.ultimaGestionAt.toISOString()).toBe('2026-12-18T15:00:00.000Z')
    expect(v?.updatedAt.getTime()).toBe(vacio.updatedAt.getTime())
    expect(v?.notas).toHaveLength(0)
    expect(await leer(editado.id)).toMatchObject({ piezasReemplazar: 'Dos molares', plazoTratamiento: 'INMEDIATO' })

    // Idempotente: una segunda corrida ya no tiene nada que llenar.
    const otra = await backfillRespuestasLead(db(), { apply: true })
    expect(otra.escritos).toEqual({ plazoTratamiento: 0, piezasReemplazar: 0 })
  })
})
