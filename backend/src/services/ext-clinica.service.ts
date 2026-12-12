import type { TenantClient } from '@/db/tenant'
import { badRequest, notFound } from '@/lib/errors'
import { snapGrid } from '@/lib/agenda-grilla'
import { addDaysYmd, fromMin, rangoFechasUtc, todayYmd, toMin, tzDePais, weekdayOfYmd } from '@/lib/tz'
import { CITA_ESTADOS } from '@shared/constants/cita-estados'
import { conTitulo } from '@shared/utils/nombre'
import { slotsLibres } from '@/services/agenda-online.service'
import { campanaKeyDe, etiquetaCampana, getCampanasMap } from '@/services/crm.service'
import { resumenPaciente } from '@/services/pacientes.service'
import { totalesDePlan } from '@/services/tratamientos.service'
import { listarDoctores } from '@/services/usuarios.service'
import { edadEnAnios } from '@/services/asistente/herramientas/comun'

// Agenda y pacientes para el conector de Claude (MCP). Solo lectura y acotado a la base de
// la clínica que resolvió la API key. Las fechas salen YA en la hora de la clínica: si
// salieran en UTC, Claude tendría que convertirlas y una cita de las 21:00 caería al día
// siguiente. La ficha CLÍNICA (alergias, antecedentes, diagnósticos, evoluciones) no sale
// por acá: es dato de salud y, a diferencia del asistente interno, el conector no
// seudonimiza (los nombres viajan junto a lo que se devuelve).

const YMD = /^\d{4}-\d{2}-\d{2}$/
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
export const ESTADOS_CITA = Object.keys(CITA_ESTADOS)
const etiquetaEstado = (e: string) => CITA_ESTADOS[e]?.label ?? e
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const soloDigitos = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

// Topes: el resultado entra entero en el contexto de Claude.
const MAX_DIAS_AGENDA = 31
const MAX_DIAS_HORAS = 14
const MAX_CITAS = 200
const MAX_PACIENTES = 25

async function zonaDe(db: TenantClient): Promise<string> {
  const c = await db.configuracion.findUnique({ where: { id: 'singleton' }, select: { pais: true } })
  return tzDePais(c?.pais)
}

// Instante → día, día de la semana y hora en la zona de la clínica.
function formateador(tz: string) {
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  return (d: Date) => {
    const p: Record<string, string> = {}
    for (const x of dtf.formatToParts(d)) p[x.type] = x.value
    const dia = `${p.year}-${p.month}-${p.day}`
    return { dia, dia_semana: DIAS[weekdayOfYmd(dia)], hora: `${p.hour}:${p.minute}` }
  }
}

function rangoDias(f: { desde?: string; hasta?: string }, tz: string, maxDias: number) {
  if (f.desde && !YMD.test(f.desde)) throw badRequest('"desde" debe venir como AAAA-MM-DD.')
  if (f.hasta && !YMD.test(f.hasta)) throw badRequest('"hasta" debe venir como AAAA-MM-DD.')
  const desde = f.desde ?? todayYmd(tz)
  const hasta = f.hasta ?? desde
  if (hasta < desde) throw badRequest('"hasta" es anterior a "desde".')
  if (hasta > addDaysYmd(desde, maxDias - 1)) throw badRequest(`El rango máximo es de ${maxDias} días: acórtalo o consulta por partes.`)
  return { desde, hasta }
}

// Profesionales con agenda que coinciden con el texto (nombre sin tildes, o el id). Sin
// texto, todos. Si nada coincide se lista quiénes hay, para que Claude reintente bien.
async function profesionales(db: TenantClient, texto?: string) {
  const lista = (await listarDoctores(db)).map((d) => ({ id: d.id, nombre: d.name || d.email || d.id }))
  if (!texto) return lista
  const n = norm(texto)
  const hits = lista.filter((p) => p.id === texto || norm(p.nombre).includes(n))
  if (!hits.length) {
    throw badRequest(`Ningún profesional coincide con "${texto}". Profesionales con agenda: ${lista.map((p) => p.nombre).join(', ') || 'ninguno'}.`)
  }
  return hits
}

const nombreDoctor = (d: { name: string | null; titulo: string; email: string | null } | null) =>
  d ? conTitulo(d.titulo, d.name) || d.email || '' : ''

// ── ver_agenda ──────────────────────────────────────────────────────────────────
export async function verAgenda(db: TenantClient, f: { desde?: string; hasta?: string; profesional?: string; estado?: string; incluirCanceladas?: boolean }) {
  const tz = await zonaDe(db)
  const { desde, hasta } = rangoDias(f, tz, MAX_DIAS_AGENDA)
  if (f.estado && !ESTADOS_CITA.includes(f.estado)) throw badRequest(`Estado desconocido: ${f.estado}. Válidos: ${ESTADOS_CITA.join(', ')}.`)
  const docs = f.profesional ? await profesionales(db, f.profesional) : null
  const r = rangoFechasUtc(desde, hasta, tz)
  const omitirCanceladas = !f.incluirCanceladas && f.estado !== 'CANCELADA'

  const citas = await db.cita.findMany({
    where: {
      fecha: { gte: r.gte, lte: r.lte },
      ...(docs ? { doctorId: { in: docs.map((d) => d.id) } } : {}),
      ...(f.estado ? { estado: f.estado } : omitirCanceladas ? { estado: { not: 'CANCELADA' } } : {}),
    },
    select: {
      id: true, fecha: true, duracion: true, estado: true, tipo: true, notas: true, sobrecupo: true, origen: true,
      paciente: { select: { id: true, nombre: true, apellido: true, telefono: true } },
      doctor: { select: { name: true, titulo: true, email: true } },
      box: { select: { nombre: true } },
    },
    orderBy: { fecha: 'asc' },
  })
  const canceladas = omitirCanceladas
    ? await db.cita.count({ where: { fecha: { gte: r.gte, lte: r.lte }, estado: 'CANCELADA', ...(docs ? { doctorId: { in: docs.map((d) => d.id) } } : {}) } })
    : 0

  const local = formateador(tz)
  const porEstado: Record<string, number> = {}
  const porProfesional: Record<string, number> = {}
  for (const c of citas) {
    const e = etiquetaEstado(c.estado)
    porEstado[e] = (porEstado[e] ?? 0) + 1
    const p = nombreDoctor(c.doctor) || 'Sin profesional'
    porProfesional[p] = (porProfesional[p] ?? 0) + 1
  }
  return {
    zona_horaria: tz, desde, hasta,
    total: citas.length,
    por_estado: porEstado,
    por_profesional: porProfesional,
    ...(canceladas ? { canceladas_no_listadas: canceladas } : {}),
    ...(citas.length > MAX_CITAS ? { aviso: `Se muestran las primeras ${MAX_CITAS} de ${citas.length}: acota el rango o filtra por profesional.` } : {}),
    citas: citas.slice(0, MAX_CITAS).map((c) => {
      const ini = local(c.fecha)
      return {
        id: c.id,
        dia: ini.dia, dia_semana: ini.dia_semana, hora: ini.hora,
        hora_fin: local(new Date(c.fecha.getTime() + c.duracion * 60_000)).hora,
        duracion_min: c.duracion,
        estado: etiquetaEstado(c.estado),
        profesional: nombreDoctor(c.doctor),
        paciente: { id: c.paciente.id, nombre: `${c.paciente.nombre} ${c.paciente.apellido}`.trim(), telefono: c.paciente.telefono ?? undefined },
        tipo: c.tipo ?? undefined,
        box: c.box?.nombre,
        notas: c.notas || undefined,
        sobrecupo: c.sobrecupo || undefined,
        reserva_online: c.origen === 'ONLINE' || undefined,
      }
    }),
  }
}

// ── horas_disponibles ───────────────────────────────────────────────────────────
// Mismo cálculo que el agendamiento online y TuBot (slotsLibres: horario del profesional
// menos citas y bloqueos), pero agrupado en tramos continuos: listar cada inicio posible
// de 15 en 15 son decenas de líneas por día que no le dicen nada más a Claude.
export async function horasDisponibles(db: TenantClient, f: { desde?: string; hasta?: string; profesional?: string; duracionMin?: number }) {
  const tz = await zonaDe(db)
  const { desde, hasta } = rangoDias(f, tz, MAX_DIAS_HORAS)
  const pedida = Number(f.duracionMin)
  const duracion = snapGrid(Number.isFinite(pedida) && pedida >= 5 && pedida <= 240 ? Math.round(pedida) : 30)
  const docs = await profesionales(db, f.profesional)
  const local = formateador(tz)

  const resultado = []
  const sinHoras: string[] = []
  for (const d of docs) {
    const slots = await slotsLibres(db, d.id, duracion, desde, hasta)
    const tramos: { ini: Date; fin: Date }[] = []
    for (const s of slots) {
      const ult = tramos[tramos.length - 1]
      if (ult && s.start.getTime() <= ult.fin.getTime()) { if (s.end > ult.fin) ult.fin = s.end }
      else tramos.push({ ini: s.start, fin: s.end })
    }
    if (!tramos.length) { sinHoras.push(d.nombre); continue }
    const dias = new Map<string, { dia: string; dia_semana: string; tramos: string[] }>()
    for (const t of tramos) {
      const a = local(t.ini)
      const dia = dias.get(a.dia) ?? { dia: a.dia, dia_semana: a.dia_semana, tramos: [] }
      dia.tramos.push(`${a.hora}–${local(t.fin).hora}`)
      dias.set(a.dia, dia)
    }
    resultado.push({ profesional: d.nombre, dias: [...dias.values()] })
  }
  return {
    zona_horaria: tz, desde, hasta, duracion_min: duracion,
    como_leer: `Cada tramo es tiempo libre continuo donde cabe una cita de ${duracion} min, empezando en cualquier bloque de 15 min que termine dentro del tramo (en "09:00–12:30" la última cabe a las ${fromMin(toMin('12:30') - duracion)}). Ya descuenta citas, bloqueos y horas pasadas.`,
    profesionales: resultado,
    ...(sinHoras.length ? { sin_horas_libres: sinHoras } : {}),
  }
}

// ── buscar_pacientes ────────────────────────────────────────────────────────────
export async function buscarPacientes(db: TenantClient, qRaw: string) {
  const q = qRaw.trim()
  if (q.length < 2) throw badRequest('Escribe al menos 2 caracteres para buscar.')
  const needle = norm(q)
  const digitos = soloDigitos(q)
  const rutBuscado = q.toLowerCase().replace(/[^0-9k]/g, '')
  // Un RUT escrito con guión no se compara contra teléfonos: sus últimos 8 dígitos
  // podrían coincidir con el número de otra persona.
  const pareceRut = /^[\d.]{6,12}-[\dkK]$/.test(q)

  // Igual que el buscador del panel: se recorre la base y se filtra en memoria (insensible
  // a tildes y mayúsculas); a la escala de una clínica (miles) es instantáneo.
  const todos = await db.paciente.findMany({
    select: {
      id: true, numero: true, rut: true, otroDocId: true, nombre: true, apellido: true, nombreSocial: true,
      telefono: true, email: true, prevision: true, fechaNacimiento: true, activo: true,
    },
    orderBy: [{ nombre: 'asc' }, { apellido: 'asc' }],
  })
  const coincide = (p: (typeof todos)[number]) => {
    if (norm(`${p.nombre} ${p.apellido}`).includes(needle)) return true
    if (p.nombreSocial && norm(p.nombreSocial).includes(needle)) return true
    if (p.email && p.email.toLowerCase().includes(needle)) return true
    if (/^\d+$/.test(q) && String(p.numero ?? '') === q) return true
    if (rutBuscado.length >= 4 && (p.rut ?? p.otroDocId ?? '').toLowerCase().replace(/[^0-9k]/g, '').includes(rutBuscado)) return true
    // Teléfono: por los últimos 8 dígitos, así "+56 9 1234 5678" y "912345678" son el mismo.
    if (!pareceRut && digitos.length >= 6 && soloDigitos(p.telefono).includes(digitos.slice(-8))) return true
    return false
  }
  // Activos primero: un dado de baja solo aparece si no hay mejores candidatos.
  const hits = todos.filter(coincide).sort((a, b) => Number(b.activo) - Number(a.activo))
  const top = hits.slice(0, MAX_PACIENTES)

  const tz = await zonaDe(db)
  const local = formateador(tz)
  const ahora = new Date()
  const citas = top.length
    ? await db.cita.findMany({
        where: { pacienteId: { in: top.map((p) => p.id) }, estado: { not: 'CANCELADA' } },
        select: { pacienteId: true, fecha: true, estado: true, doctor: { select: { name: true, titulo: true, email: true } } },
        orderBy: { fecha: 'asc' },
      })
    : []
  const ultima = new Map<string, (typeof citas)[number]>()
  const proxima = new Map<string, (typeof citas)[number]>()
  for (const c of citas) {
    if (c.fecha < ahora) ultima.set(c.pacienteId, c) // ascendente: queda la más reciente
    else if (!proxima.has(c.pacienteId)) proxima.set(c.pacienteId, c)
  }

  return {
    total_coincidencias: hits.length,
    ...(hits.length > MAX_PACIENTES ? { aviso: `Se muestran ${MAX_PACIENTES} de ${hits.length}: precisa la búsqueda (apellido, RUT o teléfono).` } : {}),
    pacientes: top.map((p) => {
      const u = ultima.get(p.id)
      const n = proxima.get(p.id)
      return {
        id: p.id,
        ficha: p.numero ?? undefined,
        nombre: `${p.nombre} ${p.apellido}`.trim(),
        documento: p.rut ?? p.otroDocId ?? undefined,
        telefono: p.telefono ?? undefined,
        email: p.email ?? undefined,
        edad: edadEnAnios(p.fechaNacimiento) ?? undefined,
        prevision: p.prevision ?? undefined,
        activo: p.activo ? undefined : false,
        ultima_cita: u ? `${local(u.fecha).dia} (${etiquetaEstado(u.estado)})` : undefined,
        proxima_cita: n ? `${local(n.fecha).dia} ${local(n.fecha).hora} con ${nombreDoctor(n.doctor)}` : undefined,
      }
    }),
  }
}

// ── ver_paciente ────────────────────────────────────────────────────────────────
const AUTOR_CLAUDE = 'Claude (conector)'

// Trazabilidad legal (Ley 20.584): que Claude consultó al paciente queda en su Historial,
// como cuando alguien del equipo abre la ficha. Best-effort y sin repetir dentro de 10 min
// (una conversación suele volver varias veces sobre el mismo paciente).
async function registrarConsulta(db: TenantClient, pacienteId: string): Promise<void> {
  try {
    const reciente = await db.auditLog.findFirst({
      where: { pacienteId, userNombre: AUTOR_CLAUDE, accion: 'ACCESO', fecha: { gte: new Date(Date.now() - 10 * 60_000) } },
      select: { id: true },
    })
    if (reciente) return
    await db.auditLog.create({
      data: { userId: null, userNombre: AUTOR_CLAUDE, accion: 'ACCESO', entidad: 'Paciente', entidadId: pacienteId, pacienteId, resumen: 'Claude consultó los datos del paciente (conector de Claude, solo lectura)' },
    })
  } catch { /* la auditoría nunca rompe la consulta */ }
}

const MAX_CITAS_PACIENTE = 10
const MAX_ACCIONES_PLAN = 40

export async function verPaciente(db: TenantClient, id: string) {
  const p = await db.paciente.findUnique({
    where: { id },
    select: {
      id: true, numero: true, rut: true, otroDocId: true, nombre: true, apellido: true, nombreSocial: true,
      fechaNacimiento: true, sexo: true, telefono: true, telefonoFijo: true, email: true, direccion: true,
      comuna: true, ciudad: true, prevision: true, apoderado: true, contactoEmergencia: true, telefonoEmergencia: true,
      observaciones: true, activo: true, createdAt: true,
    },
  })
  if (!p) throw notFound('Paciente no encontrado')

  const [tz, citas, planes, cobros, comentarios, lead, campanas, resumen] = await Promise.all([
    zonaDe(db),
    db.cita.findMany({
      where: { pacienteId: id },
      select: { id: true, fecha: true, duracion: true, estado: true, tipo: true, notas: true, doctor: { select: { name: true, titulo: true, email: true } }, box: { select: { nombre: true } } },
      orderBy: { fecha: 'desc' },
    }),
    db.planTratamiento.findMany({
      where: { pacienteId: id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, nombre: true, area: true, estado: true, createdAt: true,
        doctorTitular: { select: { name: true, titulo: true, email: true } },
        tratamientos: {
          select: {
            estado: true, precio: true, descuento: true, diente: true, cara: true, fechaCompletado: true,
            prestacion: { select: { nombre: true } },
            cobroItems: { select: { monto: true, cobro: { select: { estado: true } } } },
          },
          orderBy: { fecha: 'asc' },
        },
      },
    }),
    db.cobro.findMany({ where: { pacienteId: id, estado: 'PAGADO', anulado: false }, select: { monto: true, fechaPago: true, createdAt: true }, orderBy: { createdAt: 'desc' } }),
    db.comentarioAdministrativo.findMany({ where: { pacienteId: id }, orderBy: { createdAt: 'desc' }, take: 10, select: { texto: true, autorNombre: true, createdAt: true } }),
    db.lead.findFirst({ where: { pacienteId: id }, orderBy: { createdAt: 'asc' }, select: { id: true, origen: true, estado: true, campana: true, utmCampaign: true, landing: true, createdAt: true } }),
    getCampanasMap(db),
    resumenPaciente(db, id),
  ])
  const abonosLibres = planes.length
    ? await db.cobroItem.findMany({ where: { planId: { in: planes.map((x) => x.id) }, tratamientoId: null, cobro: { estado: 'PAGADO', anulado: false } }, select: { planId: true, monto: true } })
    : []
  const abonoPorPlan = new Map<string, number>()
  for (const it of abonosLibres) if (it.planId) abonoPorPlan.set(it.planId, (abonoPorPlan.get(it.planId) ?? 0) + it.monto)

  await registrarConsulta(db, id)

  const local = formateador(tz)
  const ahora = new Date()
  const cita = (c: (typeof citas)[number]) => {
    const l = local(c.fecha)
    return {
      dia: l.dia, dia_semana: l.dia_semana, hora: l.hora, duracion_min: c.duracion,
      estado: etiquetaEstado(c.estado), profesional: nombreDoctor(c.doctor),
      tipo: c.tipo ?? undefined, box: c.box?.nombre, notas: c.notas || undefined,
    }
  }
  const proximas = citas.filter((c) => c.fecha >= ahora && c.estado !== 'CANCELADA').reverse()
  const pasadas = citas.filter((c) => c.fecha < ahora)
  const conteo: Record<string, number> = {}
  for (const c of citas) { const e = etiquetaEstado(c.estado); conteo[e] = (conteo[e] ?? 0) + 1 }
  const ultimoPago = cobros[0]

  return {
    id: p.id,
    ficha: p.numero ?? undefined,
    nombre: `${p.nombre} ${p.apellido}`.trim(),
    nombre_social: p.nombreSocial ?? undefined,
    documento: p.rut ?? p.otroDocId ?? undefined,
    edad: edadEnAnios(p.fechaNacimiento) ?? undefined,
    fecha_nacimiento: p.fechaNacimiento ? p.fechaNacimiento.toISOString().slice(0, 10) : undefined,
    sexo: p.sexo ?? undefined,
    telefono: p.telefono ?? undefined,
    telefono_fijo: p.telefonoFijo ?? undefined,
    email: p.email ?? undefined,
    direccion: [p.direccion, p.comuna, p.ciudad].filter(Boolean).join(', ') || undefined,
    prevision: p.prevision ?? undefined,
    apoderado: p.apoderado ?? undefined,
    contacto_emergencia: [p.contactoEmergencia, p.telefonoEmergencia].filter(Boolean).join(' · ') || undefined,
    observaciones: p.observaciones || undefined,
    activo: p.activo,
    paciente_desde: local(p.createdAt).dia,
    ...(lead ? {
      origen_crm: {
        lead_id: lead.id, origen: lead.origen, estado: lead.estado,
        campana: etiquetaCampana(campanaKeyDe(lead), campanas), ingreso: local(lead.createdAt).dia,
      },
    } : {}),
    citas: {
      conteo_por_estado: conteo,
      proximas: proximas.slice(0, MAX_CITAS_PACIENTE).map(cita),
      ultimas: pasadas.slice(0, MAX_CITAS_PACIENTE).map(cita),
    },
    planes: planes.map((pl) => {
      const t = totalesDePlan(pl.tratamientos, abonoPorPlan.get(pl.id) ?? 0)
      return {
        nombre: pl.nombre, area: pl.area, estado: pl.estado, creado: local(pl.createdAt).dia,
        profesional: nombreDoctor(pl.doctorTitular) || undefined,
        total: t.total, abonado: t.abonado, saldo: t.saldo,
        acciones: pl.tratamientos.slice(0, MAX_ACCIONES_PLAN).map((a) => ({
          prestacion: a.prestacion.nombre,
          diente: a.diente ?? undefined,
          cara: a.cara ?? undefined,
          estado: a.estado,
          valor: Math.round(a.precio * (1 - (a.descuento || 0) / 100)),
          realizada: a.fechaCompletado ? a.fechaCompletado.toISOString().slice(0, 10) : undefined,
        })),
        ...(pl.tratamientos.length > MAX_ACCIONES_PLAN ? { acciones_no_listadas: pl.tratamientos.length - MAX_ACCIONES_PLAN } : {}),
      }
    }),
    pagos: {
      nro_pagos: cobros.length,
      total_pagado: cobros.reduce((s, c) => s + c.monto, 0),
      ultimo_pago: ultimoPago ? { dia: local(ultimoPago.fechaPago ?? ultimoPago.createdAt).dia, monto: ultimoPago.monto } : undefined,
      valor_realizado: resumen.realizado,
      saldo_por_lo_realizado: resumen.saldo,
    },
    comentarios_administrativos: comentarios.map((c) => ({ dia: local(c.createdAt).dia, autor: c.autorNombre, texto: c.texto })),
    no_incluye: 'La ficha clínica (alergias, antecedentes, diagnósticos, notas clínicas y evoluciones) no se comparte por este conector.',
  }
}
