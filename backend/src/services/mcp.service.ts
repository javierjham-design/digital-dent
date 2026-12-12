import type { TenantClient } from '@/db/tenant'
import { AppError, badRequest } from '@/lib/errors'
import { log, serializeError } from '@/lib/logger'
import * as crmSvc from '@/services/crm.service'
import { estadisticasPlataforma } from '@/services/ext.service'

// Conector REMOTO de Claude: MCP sobre HTTP (JSON-RPC, respuesta JSON). Son las mismas
// herramientas de solo lectura del servidor local (mcp-server/), pero sin instalar nada:
// en Claude se agrega pegando una URL (Configuración → Conectores). Llama a los services
// en el mismo proceso con el tenant que ya resolvió la API key, así que no puede ver otra
// clínica ni escribir.

type Args = Record<string, unknown>
interface Herramienta {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  run: (db: TenantClient, a: Args) => Promise<unknown>
}

const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const requerido = (v: unknown, campo: string) => {
  const t = texto(v)
  if (!t) throw badRequest(`Falta "${campo}".`)
  return t
}
const rango = (a: Args) => ({ desde: texto(a.desde), hasta: texto(a.hasta) })

const FECHA_DESDE = { type: 'string', description: 'fecha inicio YYYY-MM-DD (hora de Chile)' }
const FECHA_HASTA = { type: 'string', description: 'fecha fin YYYY-MM-DD (hora de Chile)' }
const SIN_ARGS = { type: 'object', properties: {}, additionalProperties: false }
const SOLO_RANGO = { type: 'object', properties: { desde: FECHA_DESDE, hasta: FECHA_HASTA }, additionalProperties: false }

export const HERRAMIENTAS: Herramienta[] = [
  {
    name: 'buscar_leads',
    title: 'Buscar leads',
    description: 'Busca leads/prospectos del CRM de la clínica. Filtros opcionales por estado, origen, texto (nombre/teléfono/email/campaña) y rango de fechas. Devuelve hasta 500.',
    inputSchema: {
      type: 'object',
      properties: {
        estado: { type: 'string', enum: ['NUEVO', 'CONTACTADO', 'AGENDADO', 'CONVERTIDO', 'PERDIDO'] },
        origen: { type: 'string', description: 'FORMULARIO | META | INSTAGRAM | AGENDA_ONLINE | MANUAL | OTRO' },
        q: { type: 'string', description: 'texto libre: nombre, teléfono, email o campaña' },
        desde: FECHA_DESDE,
        hasta: FECHA_HASTA,
      },
      additionalProperties: false,
    },
    run: (db, a) => crmSvc.listarLeads(db, { estado: texto(a.estado), origen: texto(a.origen), q: texto(a.q), ...rango(a) }),
  },
  {
    name: 'ver_lead',
    title: 'Ver un lead',
    description: 'Detalle completo de un lead por su id: datos, respuestas del formulario de Meta, tracking (UTM, click-ids), estado del embudo y el historial de notas.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'id del lead' } }, required: ['id'], additionalProperties: false },
    run: (db, a) => crmSvc.obtenerLead(db, requerido(a.id, 'id')),
  },
  {
    name: 'resumen_crm',
    title: 'Resumen del CRM',
    description: 'Resumen del embudo del CRM: total de leads y cantidades por estado y por origen.',
    inputSchema: SIN_ARGS,
    run: (db) => crmSvc.resumenCrm(db),
  },
  {
    name: 'estadisticas_plataforma',
    title: 'Estadísticas de la clínica',
    description: 'Estadísticas generales de la clínica: pacientes (total/activos), citas (hoy y próximos 7 días) y leads (por estado y origen).',
    inputSchema: SIN_ARGS,
    run: (db) => estadisticasPlataforma(db),
  },
  {
    name: 'ingresos_por_campana',
    title: 'Ingresos por campaña',
    description: 'ROI por campaña: ingreso REAL cobrado atribuido a cada campaña de Meta. Por campaña (sin mezclar): nº de leads, nº de convertidos y total_cobrado (cobros PAGADOS no anulados de los pacientes vinculados a esos leads), con el detalle por paciente (total cobrado, valor del plan, fecha del primer cobro). El rango acota los leads por su fecha de ingreso.',
    inputSchema: SOLO_RANGO,
    run: (db, a) => crmSvc.ingresosPorCampana(db, rango(a)),
  },
  {
    name: 'pagos_paciente',
    title: 'Pagos de un paciente',
    description: 'Pagos y plan de un paciente (por id): nº de cobros, total cobrado, valor del plan de tratamiento y fecha del primer cobro. El id viene en el campo pacienteId de un lead convertido.',
    inputSchema: { type: 'object', properties: { pacienteId: { type: 'string', description: 'id del paciente' } }, required: ['pacienteId'], additionalProperties: false },
    run: (db, a) => crmSvc.pagosDePaciente(db, requerido(a.pacienteId, 'pacienteId')),
  },
  {
    name: 'asistencia_por_campana',
    title: 'Asistencia por campaña',
    description: 'Asistencia / no-show por campaña: de los leads que agendaron, cuántos asistieron, no asistieron o están pendientes de marcar, con tasa_asistencia y tasa_noshow (sobre los resueltos). El rango acota por fecha de ingreso del lead.',
    inputSchema: SOLO_RANGO,
    run: (db, a) => crmSvc.asistenciaPorCampana(db, rango(a)),
  },
  {
    name: 'no_shows',
    title: 'No-shows para recaptura',
    description: 'No-shows recientes para recaptura (agendaron y NO asistieron): nombre, teléfono, campaña, fecha de la cita, leadId y recaptura_enviada (si Cláriva ya disparó la recaptura a TuBot). Sin rango, últimos 30 días; el rango acota por fecha de la cita.',
    inputSchema: SOLO_RANGO,
    run: (db, a) => crmSvc.listarNoShowsRecaptura(db, rango(a)),
  },
]
const POR_NOMBRE = new Map(HERRAMIENTAS.map((h) => [h.name, h]))

const SERVIDOR = { name: 'clariva', title: 'Cláriva', version: '1.1.0' }
const INSTRUCCIONES = 'Datos de SOLO LECTURA de una clínica en Cláriva (Chile): leads del CRM, campañas de Meta, citas, asistencia y pagos. Fechas YYYY-MM-DD en hora de Chile; montos en pesos chilenos (CLP) enteros.'
// Un lote JSON-RPC sin tope es amplificación: un POST barato con miles de llamadas a la base.
export const MAX_LOTE = 10

type Id = string | number | null
type Respuesta = { jsonrpc: '2.0'; id: Id; result?: unknown; error?: { code: number; message: string } }
const ok = (id: Id, result: unknown): Respuesta => ({ jsonrpc: '2.0', id, result })
const fallo = (id: Id, code: number, message: string): Respuesta => ({ jsonrpc: '2.0', id, error: { code, message } })

async function llamarHerramienta(db: TenantClient, id: Id, params: Args): Promise<Respuesta> {
  const h = POR_NOMBRE.get(String(params.name ?? ''))
  if (!h) return fallo(id, -32602, `Herramienta desconocida: ${String(params.name ?? '')}`)
  const args = params.arguments && typeof params.arguments === 'object' ? (params.arguments as Args) : {}
  const t0 = Date.now()
  try {
    const out = await h.run(db, args)
    log.info('mcp: herramienta', { tool: h.name, ms: Date.now() - t0, ok: true })
    return ok(id, { content: [{ type: 'text', text: JSON.stringify(out) }] })
  } catch (e) {
    // Un AppError es un mensaje para el usuario («Lead no encontrado»); cualquier otro
    // puede traer internals (Prisma reproduce los argumentos de la query) → genérico.
    const msg = e instanceof AppError ? e.message : 'Error interno al consultar Cláriva.'
    if (!(e instanceof AppError)) log.error('mcp: herramienta falló', { tool: h.name, err: serializeError(e) })
    return ok(id, { content: [{ type: 'text', text: `Error: ${msg}` }], isError: true })
  }
}

async function responderUno(db: TenantClient, m: unknown): Promise<Respuesta | null> {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return fallo(null, -32600, 'Petición JSON-RPC inválida.')
  const { id, method, params } = m as { id?: Id; method?: unknown; params?: Args }
  // Sin id es una notificación (p. ej. notifications/initialized): no lleva respuesta.
  const esNotificacion = id === undefined
  const p = params && typeof params === 'object' ? params : {}
  switch (method) {
    case 'initialize':
      return esNotificacion ? null : ok(id, {
        // Se devuelve la versión que pide el cliente: solo usamos tools con respuesta
        // JSON, que no cambió entre versiones del protocolo.
        protocolVersion: texto(p.protocolVersion) ?? '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVIDOR,
        instructions: INSTRUCCIONES,
      })
    case 'ping':
      return esNotificacion ? null : ok(id, {})
    case 'tools/list':
      return esNotificacion ? null : ok(id, {
        tools: HERRAMIENTAS.map((h) => ({
          name: h.name,
          title: h.title,
          description: h.description,
          inputSchema: h.inputSchema,
          annotations: { title: h.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        })),
      })
    case 'tools/call':
      return esNotificacion ? null : llamarHerramienta(db, id, p)
    default:
      if (esNotificacion) return null
      return fallo(id, -32601, `Método no soportado: ${String(method)}`)
  }
}

/** Responde un cuerpo JSON-RPC (mensaje o lote). `null` = solo había notificaciones (HTTP 202). */
export async function responderMcp(db: TenantClient, body: unknown): Promise<Respuesta | Respuesta[] | null> {
  if (Array.isArray(body)) {
    if (body.length === 0) return fallo(null, -32600, 'Lote vacío.')
    if (body.length > MAX_LOTE) return fallo(null, -32600, `Demasiadas operaciones en un lote (${body.length}); el máximo es ${MAX_LOTE}.`)
    const out = (await Promise.all(body.map((m) => responderUno(db, m)))).filter((r): r is Respuesta => r !== null)
    return out.length ? out : null
  }
  return responderUno(db, body)
}
