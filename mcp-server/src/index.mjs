#!/usr/bin/env node
// Servidor MCP de Cláriva. Expone a Claude (Desktop / Code) herramientas
// READ-ONLY para consultar la agenda, los pacientes, los leads del CRM y
// estadísticas de la clínica.
// Se autentica con una API key por clínica (X-API-Key) contra el backend de
// Cláriva. No expone datos de otras clínicas ni permite escritura.
//
// Variables de entorno requeridas:
//   CLARIVA_BASE_URL  ej: https://tu-app.up.railway.app/api/v1
//   CLARIVA_API_KEY   la key generada en Gestión → "Conectar con Claude"
// (Sin instalar nada: el backend atiende las mismas herramientas en POST /api/v1/mcp/:key.)

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

const BASE = (process.env.CLARIVA_BASE_URL || '').replace(/\/+$/, '')
const KEY = process.env.CLARIVA_API_KEY || ''

if (!BASE || !KEY) {
  console.error('[clariva-mcp] Faltan CLARIVA_BASE_URL y/o CLARIVA_API_KEY en el entorno.')
  process.exit(1)
}

async function api(path, params) {
  const url = new URL(`${BASE}${path}`)
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && String(v) !== '') url.searchParams.set(k, String(v))
    }
  }
  const res = await fetch(url, { headers: { 'X-API-Key': KEY, Accept: 'application/json' } })
  const text = await res.text()
  if (!res.ok) throw new Error(`Cláriva respondió ${res.status}: ${text.slice(0, 400)}`)
  return text
}

const asText = (t) => ({ content: [{ type: 'text', text: typeof t === 'string' ? t : JSON.stringify(t, null, 2) }] })

const server = new McpServer({ name: 'clariva', version: '1.2.0' })

server.tool(
  'buscar_leads',
  'Busca leads/prospectos del CRM de la clínica. Filtros opcionales por estado, origen, texto (nombre/teléfono/email/campaña) y rango de fechas. Devuelve hasta 500.',
  {
    estado: z.enum(['NUEVO', 'CONTACTADO', 'AGENDADO', 'CONVERTIDO', 'PERDIDO']).optional(),
    origen: z.string().optional().describe('FORMULARIO | META | INSTAGRAM | AGENDA_ONLINE | MANUAL | OTRO'),
    q: z.string().optional().describe('texto libre: nombre, teléfono, email o campaña'),
    desde: z.string().optional().describe('fecha inicio YYYY-MM-DD'),
    hasta: z.string().optional().describe('fecha fin YYYY-MM-DD'),
  },
  async (args) => asText(await api('/ext/leads', args)),
)

server.tool(
  'ver_lead',
  'Devuelve el detalle completo de un lead por su id, incluyendo tracking (UTM, click-ids), estado del embudo y el historial de notas.',
  { id: z.string().describe('id del lead') },
  async ({ id }) => asText(await api(`/ext/leads/${encodeURIComponent(id)}`)),
)

server.tool(
  'resumen_crm',
  'Resumen del embudo del CRM: total de leads y cantidades por estado y por origen.',
  {},
  async () => asText(await api('/ext/resumen')),
)

server.tool(
  'estadisticas_plataforma',
  'Estadísticas generales de la clínica: pacientes (total/activos), citas (hoy y próximos 7 días) y leads (por estado y origen).',
  {},
  async () => asText(await api('/ext/stats')),
)

server.tool(
  'ingresos_por_campana',
  'ROI por campaña: ingreso REAL cobrado atribuido a cada campaña de Meta. Agrupa por campaña (sin mezclar) y devuelve, por cada una: nº de leads, nº de convertidos y total_cobrado (suma de cobros PAGADOS no anulados de los pacientes vinculados a esos leads convertidos), más el detalle por paciente (total cobrado, valor del plan, fecha del primer cobro). El rango acota los leads por su fecha de ingreso. Read-only.',
  {
    desde: z.string().optional().describe('fecha inicio YYYY-MM-DD (acota los leads por fecha de ingreso)'),
    hasta: z.string().optional().describe('fecha fin YYYY-MM-DD'),
  },
  async (args) => asText(await api('/ext/ingresos-por-campana', args)),
)

server.tool(
  'pagos_paciente',
  'Pagos y plan de un paciente (por id): si pagó, nº de cobros, total cobrado, valor del plan de tratamiento y fecha del primer cobro. Útil para enriquecer ver_lead con el ingreso real del paciente vinculado. Read-only.',
  { pacienteId: z.string().describe('id del paciente (viene en el campo pacienteId del lead convertido)') },
  async ({ pacienteId }) => asText(await api(`/ext/pagos-paciente/${encodeURIComponent(pacienteId)}`)),
)

server.tool(
  'asistencia_por_campana',
  'Asistencia / no-show por campaña: sobre los leads que agendaron una cita, cuántos asistieron, no asistieron o están pendientes de marcar, con tasa_asistencia y tasa_noshow (sobre los resueltos). El rango acota por fecha de ingreso del lead. Read-only.',
  {
    desde: z.string().optional().describe('fecha inicio YYYY-MM-DD'),
    hasta: z.string().optional().describe('fecha fin YYYY-MM-DD'),
  },
  async (args) => asText(await api('/ext/asistencia-por-campana', args)),
)

server.tool(
  'no_shows',
  'Lista de no-shows recientes para recaptura (pacientes que agendaron y NO asistieron): nombre, teléfono, campaña, fecha de la cita, leadId y flag recaptura_enviada (si Cláriva ya disparó la recaptura a TuBot). Sin rango, últimos 30 días. Úsalo para reenganchar a los que no llegaron. Read-only.',
  {
    desde: z.string().optional().describe('fecha inicio YYYY-MM-DD (por fecha de la cita)'),
    hasta: z.string().optional().describe('fecha fin YYYY-MM-DD'),
  },
  async (args) => asText(await api('/ext/no-shows', args)),
)

const ESTADOS_CITA = ['PENDIENTE', 'CONFIRMADA', 'CONFIRMADO', 'EN_ESPERA', 'EN_ATENCION', 'ATENDIDA', 'NO_ASISTIO', 'CANCELADA']

server.tool(
  'ver_agenda',
  'Citas de la agenda en un rango de días (por defecto HOY; máximo 31 días), en hora de la clínica: día, hora, duración, estado, profesional, box, paciente (id, nombre, teléfono), tipo y notas, con conteos por estado y por profesional. Las canceladas se omiten salvo que se pidan. Read-only.',
  {
    desde: z.string().optional().describe('fecha inicio YYYY-MM-DD'),
    hasta: z.string().optional().describe('fecha fin YYYY-MM-DD'),
    profesional: z.string().optional().describe('nombre (o parte) del profesional'),
    estado: z.enum(ESTADOS_CITA).optional().describe('PENDIENTE = Agendada, CONFIRMADA = Notificado por WhatsApp, CONFIRMADO = Confirmado por el paciente'),
    incluir_canceladas: z.boolean().optional(),
  },
  async (args) => asText(await api('/ext/agenda', args)),
)

server.tool(
  'horas_disponibles',
  'Horas libres para agendar por profesional y día (por defecto HOY; máximo 14 días), en tramos continuos donde cabe una cita de la duración pedida (30 min por defecto). Descuenta citas, bloqueos y horas pasadas. Read-only.',
  {
    desde: z.string().optional().describe('fecha inicio YYYY-MM-DD'),
    hasta: z.string().optional().describe('fecha fin YYYY-MM-DD'),
    profesional: z.string().optional().describe('nombre (o parte) del profesional'),
    duracion_min: z.number().int().min(5).max(240).optional(),
  },
  async (args) => asText(await api('/ext/horas-disponibles', args)),
)

server.tool(
  'buscar_pacientes',
  'Busca pacientes por nombre, apellido, RUT o documento, teléfono, email o nº de ficha. Devuelve hasta 25 con id, documento, contacto, edad, previsión, última y próxima cita. Read-only.',
  { q: z.string().min(2).describe('nombre, RUT, teléfono, email o nº de ficha') },
  async (args) => asText(await api('/ext/pacientes', args)),
)

server.tool(
  'ver_paciente',
  'Datos de un paciente por id: contacto, previsión, origen en el CRM, próximas y últimas citas, planes de tratamiento (acciones, total, abonado, saldo), pagos y comentarios administrativos. No incluye la ficha clínica. La consulta queda en el historial del paciente. Read-only.',
  { id: z.string().describe('id del paciente') },
  async ({ id }) => asText(await api(`/ext/pacientes/${encodeURIComponent(id)}`)),
)

const transport = new StdioServerTransport()
await server.connect(transport)
console.error('[clariva-mcp] Servidor MCP de Cláriva listo (read-only).')
