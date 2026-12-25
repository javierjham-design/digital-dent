import { randomUUID, randomBytes } from 'node:crypto'
import type { TenantClient } from '@/db/tenant'
import { badRequest, notFound } from '@/lib/errors'
import { actorName, type JwtPayload } from '@/services/auth.service'
import { enviarEventoMeta, metaHabilitado, probarConexionMeta, type MetaConfig, type MetaSendResult,
  enviarEventoCrmMeta, crmMetaHabilitado, probarConexionCrmMeta, type MetaCrmConfig } from '@/lib/meta'
import { encryptNullable, decryptNullable } from '@/lib/crypto'
import { control } from '@/db/control'
import { crearCita } from '@/services/citas.service'
import { rangoFechasUtc } from '@/lib/tz'
import { log, serializeError } from '@/lib/logger'
import { captureError } from '@/lib/observability'
import { siguienteNumero } from '@/lib/correlativo'
import { derivarRespuestasLead } from '@/lib/respuestas-lead'
import { PLAZOS_TRATAMIENTO, esPlazoTratamiento } from '@shared/constants/plazo-tratamiento'

const ESTADOS = ['NUEVO', 'CONTACTADO', 'AGENDADO', 'CONVERTIDO', 'PERDIDO']
// Etapa del embudo (estado del lead) → nombre del evento de CRM que Meta espera.
// PERDIDO no se emite. NUEVO se emite como "Lead" al crear el lead.
// Nombres EXACTOS que espera el embudo de "clientes potenciales calificados" de
// Meta (case-sensitive): lead (entrada) · Schedule (agendó) · customer (convirtió).
// CONTACTADO no forma parte del embudo positivo → no se emite.
const CRM_ETAPA_EVENTO: Record<string, string> = { AGENDADO: 'Schedule', CONVERTIDO: 'customer' }
// Leads "abiertos" que requieren seguimiento; si pasan de N días sin gestión humana, alertan.
const ESTADOS_ABIERTOS = ['NUEVO', 'CONTACTADO']
const DIAS_SIN_GESTION_DEFAULT = 4
const clampDias = (n: unknown) => { const v = Math.round(Number(n)); return Number.isFinite(v) ? Math.min(90, Math.max(1, v)) : DIAS_SIN_GESTION_DEFAULT }
// Umbral de días sin gestión, configurable por clínica (Configuracion.crmDiasSinGestion).
async function getDiasSinGestion(db: TenantClient): Promise<number> {
  const c = await db.configuracion.findUnique({ where: { id: 'singleton' }, select: { crmDiasSinGestion: true } })
  return clampDias(c?.crmDiasSinGestion ?? DIAS_SIN_GESTION_DEFAULT)
}
const nuevoToken = () => randomBytes(9).toString('base64url')

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// ── Resolución de identidad (FIX A) ───────────────────────────────────────────
// Teléfono → forma canónica para comparar: quita todo lo no-dígito, el código de
// país (56 de Chile) y ceros iniciales; devuelve los últimos 8 dígitos (el número
// de abonado). Así "954814817" y "+56954814817" y "0954814817" matchean.
export function telCanonico(t?: string | null): string | null {
  let d = (t ?? '').replace(/\D/g, '')
  if (!d) return null
  if (d.length > 9 && d.startsWith('56')) d = d.slice(2) // código país Chile
  d = d.replace(/^0+/, '')
  return d.length >= 8 ? d.slice(-8) : d
}
// Igual que telCanonico pero conserva el número COMPLETO (sin recortar a los últimos 8). Para
// acciones DESTRUCTIVAS/irreversibles (fusionar y borrar): los últimos-8 confunden un móvil con
// un fijo que compartan esos dígitos → fusionaría dos personas distintas. El número completo no.
export function telCanonicoFull(t?: string | null): string | null {
  let d = (t ?? '').replace(/\D/g, '')
  if (!d) return null
  if (d.length > 9 && d.startsWith('56')) d = d.slice(2)
  d = d.replace(/^0+/, '')
  return d.length >= 8 ? d : null
}
export function emailCanonico(e?: string | null): string | null {
  const v = (e ?? '').trim().toLowerCase()
  return v || null
}
// ¿Dos personas son la MISMA por teléfono normalizado O email? Una persona = un registro.
export function mismaPersona(a: { telefono?: string | null; email?: string | null }, b: { telefono?: string | null; email?: string | null }): boolean {
  const ta = telCanonico(a.telefono), tb = telCanonico(b.telefono)
  if (ta && tb && ta === tb) return true
  const ea = emailCanonico(a.email), eb = emailCanonico(b.email)
  return Boolean(ea && eb && ea === eb)
}

// ── Campañas ──────────────────────────────────────────────────────────────────
// Clave de campaña de un lead: campaña explícita → utm_campaign → URL de origen
// (landing, normalizada) → '' (sin campaña). Es lo que agrupa/filtra los leads.
function normalizarLanding(url: string): string {
  try { const u = new URL(url); return (u.hostname + u.pathname).replace(/\/+$/, '') || u.hostname } catch { return url.trim() }
}
export function campanaKeyDe(l: { campana?: string | null; utmCampaign?: string | null; landing?: string | null }): string {
  const explicita = clean(l.campana) || clean(l.utmCampaign)
  if (explicita) return explicita
  const land = clean(l.landing)
  return land ? normalizarLanding(land) : ''
}
// Mapa de renombres guardado en la config (JSON). clave de campaña → nombre visible.
export async function getCampanasMap(db: TenantClient): Promise<Record<string, string>> {
  const c = await db.configuracion.findUnique({ where: { id: 'singleton' }, select: { crmCampanas: true } })
  if (!c?.crmCampanas) return {}
  try { const o = JSON.parse(c.crmCampanas); return o && typeof o === 'object' ? o as Record<string, string> : {} } catch { return {} }
}
// Etiqueta visible de una campaña: renombre configurado, o la clave tal cual, o
// '(Sin campaña)' cuando el lead no trae ninguna señal de origen.
export function etiquetaCampana(key: string, map: Record<string, string>): string {
  if (map[key]) return map[key]
  return key || '(Sin campaña)'
}

// TTL del test_event_code: se auto-desactiva pasado este tiempo para que no quede
// activo por accidente (los eventos con test_event_code NO cuentan para optimización).
const TEST_CODE_TTL_MIN = 120

// Devuelve el test_event_code SOLO si sigue vigente (metaTestCodeHasta > ahora).
// Pasada la ventana, se ignora y los eventos reales vuelven a contar.
function testCodeVigente(testCode?: string | null, hasta?: Date | null): string | null {
  if (!testCode) return null
  if (!hasta || new Date(hasta).getTime() <= Date.now()) return null
  return testCode
}

export async function getMetaConfig(db: TenantClient): Promise<MetaConfig> {
  const c = await db.configuracion.findUnique({
    where: { id: 'singleton' },
    select: { metaEnabled: true, metaPixelId: true, metaCapiToken: true, metaTestCode: true, metaTestCodeHasta: true },
  })
  return { enabled: Boolean(c?.metaEnabled), pixelId: c?.metaPixelId ?? null, capiToken: c?.metaCapiToken ?? null, testCode: testCodeVigente(c?.metaTestCode, c?.metaTestCodeHasta) }
}

// Registra el RESULTADO real del envío a Meta en el lead: el flag queda en true
// SÓLO si Meta confirmó la recepción (events_received ≥ 1), y deja una nota de
// confirmación en el timeline (✅ recibido / ⚠️ error). Es el "confirmador".
export async function registrarEnvioMeta(
  db: TenantClient, leadId: string, evento: string, res: MetaSendResult,
  campo: 'metaEnviado' | 'scheduleCapiEnviado',
) {
  try {
    const texto = res.ok
      ? `✅ Meta: evento ${evento} recibido${res.recibidos ? ` (events_received: ${res.recibidos})` : ''}`
      : `⚠️ Meta: no se pudo enviar el evento ${evento} — ${res.error ?? 'error desconocido'}`
    await db.lead.update({
      where: { id: leadId },
      data: {
        ...(campo === 'metaEnviado' ? { metaEnviado: res.ok } : { scheduleCapiEnviado: res.ok }),
        notas: { create: { tipo: 'SISTEMA', texto } },
      },
    })
  } catch { /* best-effort: no rompe la operación */ }
}

// ── Evento "Schedule" a Meta (system_generated) ───────────────────────────────
// Se dispara cuando un lead pasa a AGENDADO (desde el CRM o marcado a mano) y en
// el backfill. Idempotente: no reenvía si scheduleCapiEnviado ya es true.
// Reutiliza EXACTAMENTE el helper/token/dataset/user_data del evento Lead.
type ScheduleLead = {
  id: string; email: string | null; telefono: string | null; nombre: string; apellido: string | null
  rut: string | null; externalId: string | null; fbp: string | null; fbc: string | null; ctwaClid: string | null
  leadgenId: string | null
  landing: string | null; ip: string | null; userAgent: string | null; tratamiento: string | null
  utmCampaign: string | null; utmTerm: string | null; utmContent: string | null
  fechaAgenda: Date | null; ultimaGestionAt: Date; updatedAt: Date
  scheduleEventId: string | null; scheduleCapiEnviado: boolean; vecesIngresado?: number | null
}
export type ScheduleOutcome = 'enviado' | 'error' | 'ya' | 'sin-config' | 'sin-match' | 'sin-leadgen'

// event_time = MOMENTO en que se registró el agendamiento (ultimaGestionAt / now),
// NUNCA la fechaAgenda (es un dato de negocio, no el timestamp del evento; una cita
// a futuro haría que Meta RECHACE el evento por event_time futuro). Clamp a
// [now−6d, now] (Meta rechaza > 7 días y también el futuro).
function scheduleEventTime(l: ScheduleLead): number {
  const base = l.ultimaGestionAt ?? l.updatedAt ?? new Date()
  const baseSec = Math.floor(new Date(base).getTime() / 1000)
  const nowSec = Math.floor(Date.now() / 1000)
  return Math.min(nowSec, Math.max(baseSec, nowSec - 6 * 86400))
}

// ¿El lead tiene alguna llave de match REAL para atribuir en Meta? El externalId
// sintetizado (= id del lead) y fn/ln solos NO atribuyen. Sin ninguna llave, no
// vale la pena emitir: Meta no lo puede atribuir y solo ensucia el dataset.
export function tieneMatchKeys(l: { id?: string; email?: string | null; telefono?: string | null; leadgenId?: string | null; fbc?: string | null; fbp?: string | null; externalId?: string | null }): boolean {
  const externalReal = l.externalId && l.externalId !== l.id ? l.externalId : null
  return Boolean(l.email || l.telefono || l.leadgenId || l.fbc || l.fbp || externalReal)
}

export async function dispararScheduleMeta(db: TenantClient, lead: ScheduleLead, cfg?: MetaConfig): Promise<ScheduleOutcome> {
  if (lead.scheduleCapiEnviado) return 'ya' // idempotencia
  // UNA SOLA VÍA: los leads del Formulario Instantáneo (con leadgenId) NO usan el
  // Schedule landing (dataset web); su agendamiento va al dataset de CRM vía
  // dispararEtapaCrmMeta('Schedule'). Aquí se omiten para no disparar por dos vías.
  if (lead.leadgenId) return 'sin-leadgen'
  const conf = cfg ?? await getMetaConfig(db)
  if (!metaHabilitado(conf)) return 'sin-config'
  // Sin llaves de match no se emite (no atribuye y ensucia el dataset). Se loguea.
  if (!tieneMatchKeys(lead)) {
    log.warn('meta: Schedule omitido, sin llaves de match (email/teléfono/leadgen/fbc/fbp)', { leadId: lead.id })
    return 'sin-match'
  }
  // event_id estable para deduplicar reintentos (y con el Pixel si existiera). Incluye
  // el ciclo de reingreso: si el contacto reingresa y vuelve a agendar, el event_id
  // cambia (sched_{id}_{veces}) para que Meta NO deduplique la nueva conversión. Los
  // leads ya existentes conservan su scheduleEventId actual (no reenvío retroactivo).
  const eventId = lead.scheduleEventId || `sched_${lead.id}_${lead.vecesIngresado ?? 1}`
  if (eventId !== lead.scheduleEventId) {
    await db.lead.update({ where: { id: lead.id }, data: { scheduleEventId: eventId } }).catch(() => {})
  }
  const externalId = lead.externalId || lead.rut || lead.id
  const res = await enviarEventoMeta(conf, {
    eventName: 'Schedule', eventId, actionSource: 'system_generated', eventTime: scheduleEventTime(lead),
    eventSourceUrl: lead.landing ?? null,
    email: lead.email, telefono: lead.telefono, nombre: lead.nombre, apellido: lead.apellido,
    externalId, ctwaClid: lead.ctwaClid, pais: 'cl', fbp: lead.fbp, fbc: lead.fbc,
    // Si el lead vino del Formulario Meta, ata el Schedule a su leadgen_id
    // (habilita "Leads de conversión"). Los leads de la landing van sin esto.
    leadId: lead.leadgenId ?? undefined,
    ip: lead.ip, userAgent: lead.userAgent,
    custom: {
      tratamiento: lead.tratamiento ?? undefined, campaign_id: lead.utmCampaign ?? undefined,
      adset_id: lead.utmTerm ?? undefined, ad_id: lead.utmContent ?? undefined,
    },
  })
  // Deja el flag/nota (confirmador). Si falla, scheduleCapiEnviado queda en false para reintento.
  await registrarEnvioMeta(db, lead.id, 'Schedule', res, 'scheduleCapiEnviado')
  return res.ok ? 'enviado' : 'error'
}

// ── Integración de CRM con Meta (eventos de etapa / "Leads de conversión") ─────
// Emisor NUEVO e independiente del CAPI web. Cada clínica lo activa con su propio
// dataset + token (multi-tenant, nada hardcodeado). Emite un evento por CADA
// cambio de etapa del embudo, atado al leadgen_id cuando existe.
export async function getMetaCrmConfig(db: TenantClient): Promise<MetaCrmConfig> {
  const c = await db.configuracion.findUnique({
    where: { id: 'singleton' },
    select: { metaCrmEnabled: true, metaCrmDatasetId: true, metaCrmAccessToken: true, metaTestCode: true, metaTestCodeHasta: true },
  })
  return {
    enabled: Boolean(c?.metaCrmEnabled),
    datasetId: c?.metaCrmDatasetId ?? null,
    accessToken: decryptNullable(c?.metaCrmAccessToken ?? null), // token en claro solo en memoria
    testCode: testCodeVigente(c?.metaTestCode, c?.metaTestCodeHasta),
  }
}

// Config de recepción NATIVA de Lead Ads (webhook leadgen). El token de página se
// descifra solo en memoria para llamar a Graph API.
export interface MetaLeadAdsConfig { enabled: boolean; pageId: string | null; pageToken: string | null; ultimo: string | null }
export async function getMetaLeadAdsConfig(db: TenantClient): Promise<MetaLeadAdsConfig> {
  const c = await db.configuracion.findUnique({
    where: { id: 'singleton' },
    select: { metaLeadAdsEnabled: true, metaPageId: true, metaPageAccessToken: true, metaLeadAdsUltimo: true },
  })
  return {
    enabled: Boolean(c?.metaLeadAdsEnabled),
    pageId: c?.metaPageId ?? null,
    pageToken: decryptNullable(c?.metaPageAccessToken ?? null),
    ultimo: c?.metaLeadAdsUltimo ?? null,
  }
}

// Registra el último lead recibido por el webhook (diagnóstico para la UI). Sin
// PII: solo leadgen_id, id del lead creado y timestamp.
export async function registrarLeadAdsRecibido(db: TenantClient, info: { leadgenId: string; leadId?: string; reconciliado?: boolean; duplicado?: boolean }) {
  const payload = JSON.stringify({ at: new Date().toISOString(), ...info })
  await db.configuracion.update({ where: { id: 'singleton' }, data: { metaLeadAdsUltimo: payload } }).catch(() => {})
}

// Emite el evento de la etapa al dataset de CRM de la clínica. Idempotente por
// etapa (metaCrmEtapas: CSV de eventos ya enviados). Best-effort: nunca rompe la
// operación principal ni loguea PII. Si Meta falla, no marca la etapa → se puede
// reintentar. Se llama con `void` desde los puntos de cambio de estado.
export type EtapaCrmEstado = 'enviado' | 'error' | 'ya' | 'sin-config' | 'sin-leadgen' | 'no-aplica'
export interface EtapaCrmResultado { estado: EtapaCrmEstado; error?: string }
export async function dispararEtapaCrmMeta(db: TenantClient, leadId: string, eventName: string, cfg?: MetaCrmConfig, opts?: { force?: boolean }): Promise<EtapaCrmResultado> {
  const conf = cfg ?? await getMetaCrmConfig(db)
  if (!crmMetaHabilitado(conf)) return { estado: 'sin-config' }
  const lead = await db.lead.findUnique({
    where: { id: leadId },
    select: { id: true, estado: true, nombre: true, apellido: true, email: true, telefono: true, leadgenId: true, vecesIngresado: true, metaCrmEtapas: true, fechaAgenda: true, ultimaGestionAt: true, updatedAt: true, createdAt: true },
  })
  if (!lead) return { estado: 'sin-config' }
  // SOLO leads del Formulario Instantáneo (con leadgenId) van al dataset de CRM: son
  // los que llevan user_data.lead_id para la optimización por "clientes calificados".
  // Los de la landing NO llevan lead_id y siguen su flujo actual al pixel/dataset web.
  if (!lead.leadgenId) return { estado: 'sin-leadgen' }
  // GUARD del embudo: "customer" (conversión) SOLO si el lead está realmente
  // CONVERTIDO. Nunca en AGENDADO u otro estado (evita inflar conversiones). El
  // "Schedule" del embudo lo dispara el agendamiento; nunca cae en "customer".
  if (eventName.toLowerCase() === 'customer' && lead.estado !== 'CONVERTIDO') {
    log.warn('meta-crm: "customer" OMITIDO (solo se emite en CONVERTIDO)', { leadId: lead.id, estado: lead.estado })
    return { estado: 'no-aplica' }
  }

  const veces = lead.vecesIngresado ?? 1
  // Idempotencia por ciclo de reingreso: si el contacto reingresa y reavanza, el
  // token cambia (Schedule_2) y se puede reemitir con un event_id nuevo. El guard es
  // metaCrmEtapas, NUNCA scheduleCapiEnviado (ese es del Schedule landing).
  const token = `${eventName}_${veces}`
  const enviadas = (lead.metaCrmEtapas ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  // force = reenviar aunque ya esté marcado (para los que Meta descartó, p. ej. por
  // event_time futuro). Mismo event_id → Meta deduplica lo ya recibido.
  if (enviadas.includes(token) && !opts?.force) return { estado: 'ya' }

  // event_time = MOMENTO del AGENDAMIENTO (ultimaGestionAt / now), NUNCA la fechaAgenda
  // (una cita a futuro haría que Meta rechace el evento por event_time futuro). Clamp
  // a [now−6d, now].
  const nowSec = Math.floor(Date.now() / 1000)
  const base = lead.ultimaGestionAt ?? lead.updatedAt ?? lead.createdAt ?? new Date()
  const eventTime = Math.min(nowSec, Math.max(Math.floor(new Date(base).getTime() / 1000), nowSec - 6 * 86400))
  // event_id estable y por ciclo: dedup con reintentos, pero un reingreso reavanzado
  // genera un event_id distinto para que Meta NO descarte la nueva conversión.
  const eventId = `crm_${lead.id}_${eventName}_${veces}`

  const res = await enviarEventoCrmMeta(conf, { eventName, eventId, eventTime, leadId: lead.leadgenId, email: lead.email, telefono: lead.telefono, nombre: lead.nombre, apellido: lead.apellido })
  if (res.ok) {
    // Marca la etapa (sin duplicar el token si fue un reenvío forzado) + (si es
    // Schedule) el flag dedicado del CRM, separado del landing.
    const data: Record<string, unknown> = { metaCrmEtapas: [...new Set([...enviadas, token])].join(',') }
    if (eventName.toLowerCase() === 'schedule') data.crmScheduleEnviado = true
    await db.lead.update({ where: { id: lead.id }, data }).catch((e) => log.error('meta-crm: no se pudo marcar la etapa en el lead', { eventName, leadId: lead.id, err: serializeError(e) }))
    await db.leadNota.create({ data: { leadId: lead.id, tipo: 'SISTEMA', texto: `Meta CRM: evento "${eventName}" enviado al dataset.` } }).catch(() => {})
    return { estado: 'enviado' }
  }
  log.error('meta-crm: evento RECHAZADO por Meta', { eventName, eventId, leadId: lead.id, error: res.error ?? 'sin detalle' })
  return { estado: 'error', error: res.error }
}

// ── Listado + detalle ─────────────────────────────────────────────────────────

export async function listarLeads(db: TenantClient, f: { estado?: string; origen?: string; campana?: string; q?: string; desde?: string; hasta?: string; reingresos?: boolean; plazo?: string }) {
  const where: Record<string, unknown> = {}
  if (f.estado && ESTADOS.includes(f.estado)) where.estado = f.estado
  // En el servidor y no en pantalla: el listado corta en 500 y un filtro local dejaría fuera
  // a los "lo antes posible" más antiguos sin avisar.
  if (esPlazoTratamiento(f.plazo)) where.plazoTratamiento = f.plazo
  if (f.origen) where.origen = f.origen
  if (f.reingresos) where.vecesIngresado = { gt: 1 }
  // Rango de fechas interpretado en hora de la clínica (America/Santiago), no en
  // UTC: un lead creado a las 22:00 hora Chile cuenta en el día correcto.
  if (f.desde || f.hasta) where.createdAt = rangoFechasUtc(f.desde, f.hasta)
  // Al BUSCAR ampliamos el tope: en clínicas con muchos leads, uno antiguo que matchea por
  // nombre/teléfono ya no queda fuera del top-500. El filtro fino (acentos/mayúsculas) va en memoria.
  const buscando = Boolean(f.q && f.q.trim().length >= 2)
  const [leads, campanasMap, dias] = await Promise.all([
    // Orden por ÚLTIMO ingreso: un reingreso sube al tope igual que un lead nuevo.
    // nulls last + createdAt de respaldo por si el backfill aún no corrió.
    db.lead.findMany({ where, orderBy: [{ ultimoIngresoAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], take: buscando ? 5000 : 500 }),
    getCampanasMap(db),
    getDiasSinGestion(db),
  ])
  const needle = f.q && f.q.trim().length >= 2 ? norm(f.q.trim()) : null
  const cutoff = new Date(Date.now() - dias * 86400_000)
  const conCampana = leads.map((l) => {
    const campanaKey = campanaKeyDe(l)
    const esReingreso = (l.vecesIngresado ?? 1) > 1
    // Reingreso pendiente: volvió a entrar y nadie lo gestionó desde entonces.
    const reingresoPendiente = esReingreso && !!l.ultimoIngresoAt && l.ultimoIngresoAt > l.ultimaGestionAt && l.estado !== 'CONVERTIDO'
    return {
      ...l,
      campanaKey,
      campanaLabel: etiquetaCampana(campanaKey, campanasMap),
      esReingreso,
      sinGestionar: (ESTADOS_ABIERTOS.includes(l.estado) && l.ultimaGestionAt < cutoff) || reingresoPendiente,
    }
  })
  // Filtro por campaña (clave exacta) + búsqueda de texto (incluye la etiqueta de campaña).
  return conCampana.filter((l) => {
    if (f.campana != null && f.campana !== '' && l.campanaKey !== f.campana) return false
    if (needle && !norm(`${l.nombre} ${l.apellido ?? ''} ${l.telefono ?? ''} ${l.email ?? ''} ${l.campana ?? ''} ${l.campanaLabel}`).includes(needle)) return false
    return true
  })
}

// Lista de campañas presentes (con su etiqueta y conteo) para el filtro y el
// panel de renombres. Escanea los leads del rango (o todos si no se pasa rango).
export async function listarCampanas(db: TenantClient, f?: { desde?: string; hasta?: string }) {
  const where: Record<string, unknown> = {}
  if (f?.desde || f?.hasta) where.createdAt = rangoFechasUtc(f?.desde, f?.hasta)
  const [leads, map] = await Promise.all([
    db.lead.findMany({ where, select: { campana: true, utmCampaign: true, landing: true }, take: 2000 }),
    getCampanasMap(db),
  ])
  const acc = new Map<string, number>()
  for (const l of leads) { const k = campanaKeyDe(l); acc.set(k, (acc.get(k) ?? 0) + 1) }
  return {
    campanas: [...acc.entries()]
      .map(([key, n]) => ({ key, label: etiquetaCampana(key, map), n }))
      .sort((a, b) => b.n - a.n),
  }
}

// Renombra (o restaura) una campaña: guarda/actualiza el mapa en la config. Una
// etiqueta vacía elimina el renombre (vuelve a mostrarse la clave/URL).
export async function renombrarCampana(db: TenantClient, key: string, label: string) {
  const k = (key ?? '').trim()
  if (!k) throw badRequest('Falta la campaña a renombrar')
  const map = await getCampanasMap(db)
  const nombre = (label ?? '').trim()
  if (nombre) map[k] = nombre
  else delete map[k]
  await db.configuracion.update({ where: { id: 'singleton' }, data: { crmCampanas: JSON.stringify(map) } })
  return listarCampanas(db)
}

// ── Ingreso REAL cobrado por campaña (ROI) ──────────────────────────────────────
// Para cada campaña (agrupada por su clave, SIN mezclar campañas): nº de leads, nº de
// convertidos (lead.estado=CONVERTIDO) y el total COBRADO = suma de cobros PAGADO no
// anulados de los pacientes vinculados a esos leads convertidos. "Pagó" = ≥1 cobro
// PAGADO no anulado (misma definición que backfill-conversiones / reconciliar-vinculos).
// El rango acota los leads por su fecha de ingreso (createdAt), igual que listarCampanas.
// Read-only. Pensado para el MCP (ROI por campaña sin exponer montos crudos de otros).
export async function ingresosPorCampana(db: TenantClient, f?: { desde?: string; hasta?: string }) {
  const where: Record<string, unknown> = {}
  if (f?.desde || f?.hasta) where.createdAt = rangoFechasUtc(f?.desde, f?.hasta)
  const [leads, map] = await Promise.all([
    // orderBy createdAt: la atribución por paciente toma el PRIMER lead convertido; sin orden era
    // no determinista (dependía del orden físico). Ahora es first-touch estable y reproducible.
    db.lead.findMany({ where, orderBy: { createdAt: 'asc' }, select: { id: true, estado: true, pacienteId: true, campana: true, utmCampaign: true, landing: true } }),
    getCampanasMap(db),
  ])
  // Paciente → campaña de SU lead convertido. Un paciente puede estar atado a más de un
  // lead; los cobros se cuentan UNA sola vez y se atribuyen al primer lead convertido.
  const campanaDePac = new Map<string, string>()
  for (const l of leads) {
    if (l.estado === 'CONVERTIDO' && l.pacienteId && !campanaDePac.has(l.pacienteId)) campanaDePac.set(l.pacienteId, campanaKeyDe(l))
  }
  const pacIds = [...campanaDePac.keys()]
  const [cobros, trats, pacs] = await Promise.all([
    pacIds.length ? db.cobro.findMany({ where: { pacienteId: { in: pacIds }, estado: 'PAGADO', anulado: false }, select: { pacienteId: true, monto: true, fechaPago: true, createdAt: true } }) : Promise.resolve([]),
    pacIds.length ? db.tratamiento.findMany({ where: { estado: { not: 'CANCELADO' }, plan: { pacienteId: { in: pacIds } } }, select: { precio: true, descuento: true, plan: { select: { pacienteId: true } } } }) : Promise.resolve([]),
    pacIds.length ? db.paciente.findMany({ where: { id: { in: pacIds } }, select: { id: true, nombre: true, apellido: true } }) : Promise.resolve([]),
  ])
  const porPac = new Map<string, { total: number; primera: Date | null }>()
  for (const c of cobros) {
    const g = porPac.get(c.pacienteId) ?? { total: 0, primera: null }
    g.total += c.monto
    const fp = c.fechaPago ?? c.createdAt
    if (fp && (!g.primera || fp < g.primera)) g.primera = fp
    porPac.set(c.pacienteId, g)
  }
  const planPorPac = new Map<string, number>()
  for (const t of trats) {
    const pid = t.plan?.pacienteId; if (!pid) continue
    planPorPac.set(pid, (planPorPac.get(pid) ?? 0) + Math.round(t.precio * (1 - (t.descuento || 0) / 100)))
  }
  const nombre = new Map(pacs.map((p) => [p.id, `${p.nombre} ${p.apellido ?? ''}`.trim() || p.id.slice(-6)]))

  interface Agg { key: string; label: string; leads: number; convertidos: number; total_cobrado: number; pacientes: { pacienteId: string; nombre: string; total_cobrado: number; valor_plan: number; fecha_primer_cobro: string | null }[] }
  const porCampana = new Map<string, Agg>()
  const get = (key: string): Agg => { let a = porCampana.get(key); if (!a) { a = { key, label: etiquetaCampana(key, map), leads: 0, convertidos: 0, total_cobrado: 0, pacientes: [] }; porCampana.set(key, a) } return a }
  for (const l of leads) { const a = get(campanaKeyDe(l)); a.leads++; if (l.estado === 'CONVERTIDO') a.convertidos++ }
  for (const [pid, key] of campanaDePac) {
    const a = get(key)
    const g = porPac.get(pid)
    a.total_cobrado += g?.total ?? 0
    a.pacientes.push({ pacienteId: pid, nombre: nombre.get(pid) ?? pid.slice(-6), total_cobrado: g?.total ?? 0, valor_plan: planPorPac.get(pid) ?? 0, fecha_primer_cobro: g?.primera ? g.primera.toISOString() : null })
  }
  const campanas = [...porCampana.values()].sort((a, b) => b.total_cobrado - a.total_cobrado || b.convertidos - a.convertidos)
  return {
    desde: f?.desde ?? null, hasta: f?.hasta ?? null,
    totales: { leads: leads.length, convertidos: campanas.reduce((s, c) => s + c.convertidos, 0), total_cobrado: campanas.reduce((s, c) => s + c.total_cobrado, 0) },
    campanas,
  }
}

// Pagos + plan de UN paciente (read-only): total cobrado, nº de cobros, fecha del primer
// cobro y valor del plan (netos de acciones no canceladas). Enriquece ver_lead en el MCP.
export async function pagosDePaciente(db: TenantClient, pacienteId: string) {
  const pac = await db.paciente.findUnique({ where: { id: pacienteId }, select: { id: true, nombre: true, apellido: true } })
  if (!pac) throw notFound('Paciente no encontrado')
  const [cobros, trats] = await Promise.all([
    db.cobro.findMany({ where: { pacienteId, estado: 'PAGADO', anulado: false }, select: { monto: true, fechaPago: true, createdAt: true } }),
    db.tratamiento.findMany({ where: { estado: { not: 'CANCELADO' }, plan: { pacienteId } }, select: { precio: true, descuento: true } }),
  ])
  let total = 0, primera: Date | null = null
  for (const c of cobros) { total += c.monto; const fp = c.fechaPago ?? c.createdAt; if (fp && (!primera || fp < primera)) primera = fp }
  const valorPlan = trats.reduce((s, t) => s + Math.round(t.precio * (1 - (t.descuento || 0) / 100)), 0)
  return {
    pacienteId: pac.id, nombre: `${pac.nombre} ${pac.apellido ?? ''}`.trim() || pac.id.slice(-6),
    pago: Boolean(cobros.length), nro_cobros: cobros.length, total_cobrado: total,
    valor_plan: valorPlan, fecha_primer_cobro: primera ? primera.toISOString() : null,
  }
}

// ── Asistencia por campaña (no-show / show-rate) ────────────────────────────────
// Sobre los leads que AGENDARON una cita (citaId != null), agrupados por campaña: cuántos
// asistieron (lead.asistio=true), no asistieron (false) o están pendientes de marcar (null),
// con tasa de asistencia y de no-show sobre los RESUELTOS (asistió + no asistió). El rango
// acota por fecha de ingreso del lead (createdAt). Read-only; lo usa el MCP.
export async function asistenciaPorCampana(db: TenantClient, f?: { desde?: string; hasta?: string }) {
  const where: Record<string, unknown> = { citaId: { not: null } }
  if (f?.desde || f?.hasta) where.createdAt = rangoFechasUtc(f?.desde, f?.hasta)
  const [leads, map] = await Promise.all([
    db.lead.findMany({ where, select: { asistio: true, campana: true, utmCampaign: true, landing: true } }),
    getCampanasMap(db),
  ])
  interface Agg { key: string; label: string; agendados: number; asistidos: number; no_asistio: number; pendientes: number }
  const porCampana = new Map<string, Agg>()
  const get = (key: string): Agg => { let a = porCampana.get(key); if (!a) { a = { key, label: etiquetaCampana(key, map), agendados: 0, asistidos: 0, no_asistio: 0, pendientes: 0 }; porCampana.set(key, a) } return a }
  for (const l of leads) {
    const a = get(campanaKeyDe(l))
    a.agendados++
    if (l.asistio === true) a.asistidos++
    else if (l.asistio === false) a.no_asistio++
    else a.pendientes++
  }
  const tasa = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 100) : 0)
  const campanas = [...porCampana.values()]
    .map((a) => { const resueltos = a.asistidos + a.no_asistio; return { ...a, tasa_asistencia: tasa(a.asistidos, resueltos), tasa_noshow: tasa(a.no_asistio, resueltos) } })
    .sort((a, b) => b.agendados - a.agendados)
  const t = campanas.reduce((s, c) => ({ agendados: s.agendados + c.agendados, asistidos: s.asistidos + c.asistidos, no_asistio: s.no_asistio + c.no_asistio, pendientes: s.pendientes + c.pendientes }), { agendados: 0, asistidos: 0, no_asistio: 0, pendientes: 0 })
  const resTot = t.asistidos + t.no_asistio
  return { desde: f?.desde ?? null, hasta: f?.hasta ?? null, totales: { ...t, tasa_asistencia: tasa(t.asistidos, resTot), tasa_noshow: tasa(t.no_asistio, resTot) }, campanas }
}

// Lista de no-shows recientes pendientes de recaptura (para que TuBot los reenganche). Un
// no-show = lead con asistio=false. `recaptura_enviada` indica si Cláriva ya disparó la
// recaptura (recapturaNoShowAt sellado al marcar NO_ASISTIO). Sin rango: últimos 30 días por
// fecha de la cita. Read-only; TuBot mantiene su propio estado de envío usando `recapturaAt`.
export async function listarNoShowsRecaptura(db: TenantClient, f?: { desde?: string; hasta?: string }) {
  const where: Record<string, unknown> = { asistio: false }
  where.fechaAgenda = (f?.desde || f?.hasta) ? rangoFechasUtc(f?.desde, f?.hasta) : { gte: new Date(Date.now() - 30 * 86400_000) }
  const [leads, map] = await Promise.all([
    db.lead.findMany({
      where, orderBy: { fechaAgenda: 'desc' }, take: 500,
      select: { id: true, nombre: true, apellido: true, telefono: true, campana: true, utmCampaign: true, landing: true, fechaAgenda: true, citaId: true, pacienteId: true, estado: true, recapturaNoShowAt: true },
    }),
    getCampanasMap(db),
  ])
  return {
    noShows: leads.map((l) => ({
      leadId: l.id, pacienteId: l.pacienteId, citaId: l.citaId,
      nombre: `${l.nombre} ${l.apellido ?? ''}`.trim() || l.id.slice(-6),
      telefono: l.telefono, estado: l.estado,
      campanaLabel: etiquetaCampana(campanaKeyDe(l), map),
      fechaCita: l.fechaAgenda ? l.fechaAgenda.toISOString() : null,
      recaptura_enviada: l.recapturaNoShowAt != null,
      recapturaAt: l.recapturaNoShowAt ? l.recapturaNoShowAt.toISOString() : null,
    })),
  }
}

// `rango` (opcional, aditivo) acota el embudo por fecha de ingreso del lead
// (createdAt). Sin rango, el comportamiento es el histórico (todos los leads):
// el endpoint /crm/resumen sigue igual; el rango lo usa la herramienta embudo_crm.
export async function resumenCrm(db: TenantClient, rango?: { gte?: Date; lte?: Date }) {
  const dias = await getDiasSinGestion(db)
  const cutoff = new Date(Date.now() - dias * 86400_000)
  const filtroFecha = rango && (rango.gte || rango.lte)
    ? { createdAt: { ...(rango.gte ? { gte: rango.gte } : {}), ...(rango.lte ? { lte: rango.lte } : {}) } }
    : {}
  const [porEstado, porOrigen, sinGestionar, reingresos] = await Promise.all([
    db.lead.groupBy({ by: ['estado'], _count: { _all: true }, where: filtroFecha }),
    db.lead.groupBy({ by: ['origen'], _count: { _all: true }, where: filtroFecha }),
    db.lead.count({ where: { ...filtroFecha, estado: { in: ESTADOS_ABIERTOS }, ultimaGestionAt: { lt: cutoff } } }),
    db.lead.count({ where: { ...filtroFecha, vecesIngresado: { gt: 1 } } }),
  ])
  const total = porEstado.reduce((s, r) => s + r._count._all, 0)
  return {
    total,
    estados: Object.fromEntries(porEstado.map((r) => [r.estado, r._count._all])),
    origenes: porOrigen.map((r) => ({ origen: r.origen, n: r._count._all })).sort((a, b) => b.n - a.n),
    sinGestionar,
    reingresos,
    diasSinGestion: dias,
  }
}

export async function obtenerLead(db: TenantClient, id: string) {
  const lead = await db.lead.findUnique({ where: { id }, include: { notas: { orderBy: { createdAt: 'desc' } } } })
  if (!lead) throw notFound('Lead no encontrado')
  return lead
}

// Busca un lead existente que sea la MISMA persona (para no duplicar cuando
// alguien que ya llegó por una campaña/formulario agenda luego por el link
// online). Match por external_id → RUT → teléfono → email → cookies de Meta.
// Devuelve el más reciente no cerrado (dentro de 180 días).
export interface IdentLead { rut?: string | null; telefono?: string | null; email?: string | null; fbp?: string | null; fbc?: string | null; externalId?: string | null }
export async function buscarLeadParaReserva(db: TenantClient, ident: IdentLead, opts?: { incluirConvertidos?: boolean }) {
  // FIX A: teléfono/email NORMALIZADOS (una persona = un registro).
  const tel = telCanonico(ident.telefono)
  const email = emailCanonico(ident.email)
  const desde = new Date(Date.now() - 180 * 24 * 3600_000)
  // Por defecto se excluyen los CONVERTIDOS (reserva online: no reactivar un
  // paciente). Para el REINGRESO sí se incluyen (una consulta nueva de un
  // paciente existente vuelve a NUEVO conservando su pacienteId).
  const where: Record<string, unknown> = { createdAt: { gte: desde } }
  if (!opts?.incluirConvertidos) where.estado = { not: 'CONVERTIDO' }
  const candidatos = await db.lead.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 500,
  })
  return candidatos.find((l) =>
    (!!ident.externalId && l.externalId === ident.externalId) ||
    (!!ident.rut && !!l.rut && l.rut === ident.rut) ||
    (!!tel && telCanonico(l.telefono) === tel) ||
    (!!email && emailCanonico(l.email) === email) ||
    (!!ident.fbp && !!l.fbp && l.fbp === ident.fbp) ||
    (!!ident.fbc && !!l.fbc && l.fbc === ident.fbc),
  ) ?? null
}

// ── Reingreso de contactos ────────────────────────────────────────────────────
// Un contacto cuyo teléfono/email ya existe no se duplica: "vuelve a entrar". Se
// sube al tope (ultimoIngresoAt), se apila el toque en el historial y se ajusta el
// estado. NO se pisa la atribución original (primer toque); sí se guarda el último.
export interface ToqueLead {
  origen?: string | null; campana?: string | null; campanaKey?: string | null; leadgenId?: string | null
  formId?: string | null; adId?: string | null; adsetId?: string | null; campaignId?: string | null
  utmSource?: string | null; utmMedium?: string | null; utmCampaign?: string | null; utmContent?: string | null; utmTerm?: string | null
  fbc?: string | null; fbp?: string | null
}

function entradaIngreso(t: ToqueLead): Record<string, unknown> {
  return {
    fecha: new Date().toISOString(),
    origen: t.origen ?? null, campana: t.campana ?? null, campanaKey: t.campanaKey ?? null,
    leadgenId: t.leadgenId ?? null, formId: t.formId ?? null,
    adId: t.adId ?? null, adsetId: t.adsetId ?? null, campaignId: t.campaignId ?? null,
    utmSource: t.utmSource ?? null, utmMedium: t.utmMedium ?? null, utmCampaign: t.utmCampaign ?? null,
    utmContent: t.utmContent ?? null, utmTerm: t.utmTerm ?? null, fbc: t.fbc ?? null, fbp: t.fbp ?? null,
  }
}

function parseIngresos(raw?: string | null): unknown[] {
  if (!raw) return []
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : [] } catch { return [] }
}

// ── Modelo de flujo/ciclo (FIX B) ─────────────────────────────────────────────
// El PRIMER inbound fija el FLUJO. El ciclo dura 7 días: una nueva captura dentro
// de la ventana Y del mismo flujo NO abre reingreso (mismo ciclo, solo sube). Una
// captura pasada la ventana O por OTRO flujo → REINGRESO (nuevo ciclo).
const VENTANA_CICLO_MS = 7 * 24 * 3600_000
type LeadReingreso = { id: string; estado: string; origen?: string | null; leadgenId?: string | null; citaId?: string | null; asistio?: boolean | null; vecesIngresado?: number | null; ingresos?: string | null; ultimoIngresoAt?: Date | null }
export function flujoDe(l: { leadgenId?: string | null; origen?: string | null }): string {
  return l.leadgenId ? 'META_FORM' : (l.origen ?? 'OTRO')
}
// ¿La nueva captura (por `flujoNuevo`) abre un reingreso, o cae en el ciclo vigente?
export function abreReingreso(existente: LeadReingreso, flujoNuevo: string): boolean {
  const ultimo = existente.ultimoIngresoAt ? new Date(existente.ultimoIngresoAt).getTime() : 0
  const dentroVentana = ultimo > 0 && (Date.now() - ultimo) < VENTANA_CICLO_MS
  const mismoFlujo = flujoNuevo === flujoDe(existente)
  return !dentroVentana || !mismoFlujo
}

// Decide el estado tras un reingreso (regla del negocio). Devuelve también si hay
// que resetear el ciclo de Schedule (para que un nuevo agendamiento dispare).
async function decidirEstadoReingreso(db: TenantClient, l: LeadReingreso): Promise<{ estado: string; resetSchedule: boolean }> {
  // Un CONVERTIDO conserva su estado: volverlo NUEVO borraba toda su facturación del
  // ROI por campaña (ingresosPorCampana cuenta convertidos) hasta el próximo cobro.
  // El reingreso igual sube el lead al tope, apila el toque y deja la nota de sistema,
  // así recepción lo ve; el ciclo de Schedule se resetea para poder re-agendar.
  if (l.estado === 'CONVERTIDO') return { estado: 'CONVERTIDO', resetSchedule: true }
  if (l.estado === 'PERDIDO') return { estado: 'NUEVO', resetSchedule: true }
  if (l.estado === 'AGENDADO') {
    // Cita FUTURA pendiente (y no marcada como no-asistió) → mantener AGENDADO: ya
    // está agendado, resetearlo falsearía la métrica de agendamiento.
    const citaFutura = l.citaId
      ? await db.cita.findFirst({ where: { id: l.citaId, fecha: { gte: new Date() } }, select: { id: true } })
      : null
    if (citaFutura && l.asistio !== false) return { estado: 'AGENDADO', resetSchedule: false }
    return { estado: 'NUEVO', resetSchedule: true } // cita pasada o no asistió
  }
  return { estado: l.estado, resetSchedule: true } // NUEVO / CONTACTADO → se mantiene
}

// Construye el fragmento de update para registrar un TOQUE en un lead existente.
//  · nuevoCiclo=false (mismo ciclo/flujo, dentro de ventana): solo sube (ultimoIngresoAt),
//    apila el toque y actualiza el último toque. NO incrementa vecesIngresado ni cambia estado.
//  · nuevoCiclo=true (REINGRESO: fuera de ventana u otro flujo): además incrementa
//    vecesIngresado, aplica la regla de estado y resetea el ciclo de Schedule.
// `estadoForzado` (p. ej. reserva online que agenda ahora) omite la regla de estado.
export async function construirReingreso(db: TenantClient, existente: LeadReingreso, toque: ToqueLead, opts?: { estadoForzado?: string; nuevoCiclo?: boolean }): Promise<Record<string, unknown>> {
  const nuevoCiclo = opts?.nuevoCiclo !== false // por defecto true (compat)
  const ingresos = JSON.stringify([...parseIngresos(existente.ingresos), entradaIngreso(toque)].slice(-50))
  const data: Record<string, unknown> = {
    ultimoIngresoAt: new Date(),
    ingresos,
    // Atribución de ÚLTIMO toque (no pisa la original del lead).
    ultimoOrigen: clean(toque.origen), ultimaCampana: clean(toque.campana ?? toque.utmCampaign), ultimoLeadgenId: clean(toque.leadgenId),
  }
  if (nuevoCiclo) {
    data.vecesIngresado = (existente.vecesIngresado ?? 1) + 1
    if (opts?.estadoForzado) {
      if (opts.estadoForzado !== existente.estado) data.estado = opts.estadoForzado
    } else {
      const { estado, resetSchedule } = await decidirEstadoReingreso(db, existente)
      if (estado !== existente.estado) data.estado = estado
      if (resetSchedule) { data.scheduleEventId = null; data.scheduleCapiEnviado = false; data.crmScheduleEnviado = false }
    }
  } else if (opts?.estadoForzado && opts.estadoForzado !== existente.estado) {
    data.estado = opts.estadoForzado
  }
  return data
}

// ── Captación (intake público o alta manual) ─────────────────────────────────

export interface CrearLeadInput {
  nombre: string; apellido?: string; telefono?: string; email?: string; rut?: string
  motivo?: string; tratamiento?: string; piezasReemplazar?: string; tiempoDesdePerdida?: string
  plazoTratamiento?: string
  origen?: string; campana?: string; externalId?: string; leadgenId?: string
  formularioId?: string
  utmSource?: string; utmMedium?: string; utmCampaign?: string; utmContent?: string; utmTerm?: string
  fbclid?: string; ctwaClid?: string; gclid?: string; msclkid?: string; ttclid?: string
  twclid?: string; liFatId?: string; igclid?: string; dclid?: string
  fbp?: string; fbc?: string; referrer?: string; landing?: string; tituloPagina?: string; pantalla?: string; locale?: string
  primeraVisita?: string; ultimaVisita?: string
  eventId?: string; camposExtra?: string
}

const clean = (v?: string | null) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const fecha = (v?: string | null) => { if (!v) return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d }

// Busca un lead creado en los últimos `minutos` con el mismo teléfono (por dígitos)
// o email (normalizado). Para frenar el doble submit del formulario de captación.
async function buscarDuplicadoReciente(db: TenantClient, telefono?: string, email?: string, minutos = 10) {
  const tel = telCanonico(telefono)
  const em = emailCanonico(email)
  if (!tel && !em) return null
  const desde = new Date(Date.now() - minutos * 60_000)
  const recientes = await db.lead.findMany({
    where: { createdAt: { gte: desde } },
    orderBy: { createdAt: 'desc' }, take: 50,
    select: { id: true, telefono: true, email: true, apellido: true },
  })
  return recientes.find((l) => mismaPersona(l, { telefono, email })) ?? null
}

export async function crearLead(
  db: TenantClient,
  input: CrearLeadInput,
  ctx?: { ip?: string; userAgent?: string; autorId?: string; autorNombre?: string; emitirMeta?: boolean; antiDuplicadoMin?: number; reingresarSiExiste?: boolean },
) {
  const nombre = (input.nombre ?? '').trim()
  if (!nombre) throw badRequest('Falta el nombre del prospecto')
  const eventId = input.eventId?.trim() || randomUUID()
  const emitir = ctx?.emitirMeta !== false

  // Anti-duplicado por doble submit del formulario: si el mismo teléfono/email
  // llegó en los últimos N minutos, se actualiza ese lead en vez de crear otro (y
  // NO se reemite el evento Lead, que ya salió en el primer envío).
  if (ctx?.antiDuplicadoMin && (clean(input.telefono) || clean(input.email))) {
    const dup = await buscarDuplicadoReciente(db, input.telefono, input.email, ctx.antiDuplicadoMin)
    if (dup) {
      const upd: Record<string, unknown> = { ultimaGestionAt: new Date() }
      if (!dup.telefono && clean(input.telefono)) upd.telefono = clean(input.telefono)
      if (!dup.email && clean(input.email)) upd.email = clean(input.email)
      if (!dup.apellido && clean(input.apellido)) upd.apellido = clean(input.apellido)
      return db.lead.update({
        where: { id: dup.id },
        data: { ...upd, notas: { create: { tipo: 'SISTEMA', texto: 'Reenvío del formulario ignorado (anti-duplicado).' } } },
      })
    }
  }

  // Intake público (FIX B): una persona = un registro. Si ya existe (identidad
  // robusta) NO se duplica; se registra el toque en su ciclo (reingreso si pasó la
  // ventana de 7 días o vino por otro flujo; mismo ciclo si no).
  if (ctx?.reingresarSiExiste && (clean(input.telefono) || clean(input.email))) {
    const existente = await buscarLeadParaReserva(db, { telefono: input.telefono, email: input.email, rut: input.rut }, { incluirConvertidos: true })
    if (existente) {
      const flujoNuevo = flujoDe({ leadgenId: input.leadgenId, origen: (input.origen || 'FORMULARIO').toUpperCase() })
      const nuevoCiclo = abreReingreso(existente, flujoNuevo)
      const reingreso = await construirReingreso(db, existente, {
        origen: (input.origen || 'FORMULARIO').toUpperCase(), campana: input.campana, leadgenId: input.leadgenId,
        utmSource: input.utmSource, utmMedium: input.utmMedium, utmCampaign: input.utmCampaign, utmContent: input.utmContent, utmTerm: input.utmTerm,
        fbc: input.fbc, fbp: input.fbp,
      }, { nuevoCiclo })
      const data: Record<string, unknown> = { ...reingreso,
        notas: { create: { tipo: 'SISTEMA', texto: nuevoCiclo ? `Reingreso: ${(input.origen || 'FORMULARIO').toUpperCase()}.` : 'Nueva captación dentro del ciclo vigente. Sin nuevo reingreso.' } } }
      for (const k of ['telefono', 'email', 'rut', 'apellido', 'utmCampaign', 'utmTerm', 'utmContent'] as const) {
        if (!(existente as Record<string, unknown>)[k] && clean(input[k])) data[k] = clean(input[k])
      }
      const lead = await db.lead.update({ where: { id: existente.id }, data })
      if (lead.leadgenId) void dispararEtapaCrmMeta(db, lead.id, 'lead') // idempotente por ciclo
      return lead
    }
  }

  const cfg = emitir ? await getMetaConfig(db) : null

  const lead = await db.lead.create({
    data: {
      nombre, apellido: clean(input.apellido), telefono: clean(input.telefono),
      email: clean(input.email), rut: clean(input.rut), motivo: clean(input.motivo),
      tratamiento: clean(input.tratamiento), piezasReemplazar: clean(input.piezasReemplazar),
      tiempoDesdePerdida: clean(input.tiempoDesdePerdida),
      plazoTratamiento: esPlazoTratamiento(input.plazoTratamiento) ? input.plazoTratamiento : null,
      origen: (input.origen || 'FORMULARIO').toUpperCase(), campana: clean(input.campana),
      externalId: clean(input.externalId), leadgenId: clean(input.leadgenId),
      formularioId: clean(input.formularioId), camposExtra: clean(input.camposExtra),
      utmSource: clean(input.utmSource), utmMedium: clean(input.utmMedium), utmCampaign: clean(input.utmCampaign),
      utmContent: clean(input.utmContent), utmTerm: clean(input.utmTerm),
      fbclid: clean(input.fbclid), ctwaClid: clean(input.ctwaClid), gclid: clean(input.gclid),
      msclkid: clean(input.msclkid), ttclid: clean(input.ttclid), twclid: clean(input.twclid),
      liFatId: clean(input.liFatId), igclid: clean(input.igclid), dclid: clean(input.dclid),
      fbp: clean(input.fbp), fbc: clean(input.fbc),
      referrer: clean(input.referrer), landing: clean(input.landing), tituloPagina: clean(input.tituloPagina),
      pantalla: clean(input.pantalla), locale: clean(input.locale),
      primeraVisita: fecha(input.primeraVisita), ultimaVisita: fecha(input.ultimaVisita),
      ip: ctx?.ip || null, userAgent: ctx?.userAgent || null,
      metaEventId: eventId, metaEnviado: false, // se confirma abajo con la respuesta real de Meta
      // Reingreso: el primer toque también cuenta (ultimoIngresoAt = creación) para
      // que el orden por reingreso sea consistente con leads nuevos.
      ultimoIngresoAt: new Date(),
      ultimoOrigen: (input.origen || 'FORMULARIO').toUpperCase(),
      ultimaCampana: clean(input.campana ?? input.utmCampaign), ultimoLeadgenId: clean(input.leadgenId),
      ingresos: JSON.stringify([entradaIngreso({
        origen: (input.origen || 'FORMULARIO').toUpperCase(), campana: input.campana, leadgenId: input.leadgenId,
        utmSource: input.utmSource, utmMedium: input.utmMedium, utmCampaign: input.utmCampaign,
        utmContent: input.utmContent, utmTerm: input.utmTerm, fbc: input.fbc, fbp: input.fbp,
      })]),
      notas: { create: { tipo: 'SISTEMA', texto: `Lead recibido · origen ${(input.origen || 'FORMULARIO').toUpperCase()}`, autorNombre: ctx?.autorNombre ?? null, autorId: ctx?.autorId ?? null } },
    },
  })

  // external_id estable para Meta: el que venga, o el RUT, o el id del lead.
  const externalId = lead.externalId || lead.rut || lead.id
  if (!lead.externalId) await db.lead.update({ where: { id: lead.id }, data: { externalId } })

  // Evento "Lead" a Meta (server-side), deduplicado con el Pixel por event_id.
  // Se registra el RESULTADO real (confirmador) sin bloquear la respuesta. Solo si
  // el lead tiene llaves de match (si no, no atribuye y ensucia el dataset).
  if (cfg && metaHabilitado(cfg) && tieneMatchKeys(lead)) {
    void enviarEventoMeta(cfg, {
      eventName: 'Lead', eventId, eventSourceUrl: input.landing ?? null,
      email: lead.email, telefono: lead.telefono, nombre: lead.nombre, apellido: lead.apellido,
      externalId, ctwaClid: lead.ctwaClid, pais: 'cl',
      fbp: lead.fbp, fbc: lead.fbc, ip: lead.ip, userAgent: lead.userAgent,
      custom: { content_name: lead.tratamiento ?? lead.motivo ?? undefined, source: lead.origen },
    }).then((res) => registrarEnvioMeta(db, lead.id, 'Lead', res, 'metaEnviado'))
  }

  // Etapa de entrada del embudo de CRM en Meta ("lead"). Solo aplica a leads del
  // Formulario Instantáneo (leadgenId); el guard interno omite el resto.
  void dispararEtapaCrmMeta(db, lead.id, 'lead')
  return lead
}

// ── Ingesta del Formulario Instantáneo de Meta (Instant Form, vía Make) ───────
// Los IDs de campaña/adset/ad se guardan en utm* (igual que la landing). El
// leadgen_id es la llave que luego ata el Schedule → "Leads de conversión".
// Respuestas del formulario (JSON pregunta→respuesta) de un REINGRESO: se suman a las que ya
// tenía el lead y, en la misma pregunta, gana la más reciente. Antes solo se guardaban si el
// lead no tenía ninguna, así que la pregunta nueva de un formulario editado se perdía para todo
// el que ya había consultado. Devuelve undefined si no hay nada nuevo que guardar.
export function fusionarCamposExtra(previo: string | null | undefined, nuevo: string | null | undefined): string | undefined {
  const leer = (s: string | null | undefined): Record<string, unknown> => {
    try { const o = s ? JSON.parse(s) : null; return o && typeof o === 'object' && !Array.isArray(o) ? o : {} } catch { return {} }
  }
  const agregado = leer(nuevo)
  if (!Object.keys(agregado).length) return undefined
  return JSON.stringify({ ...leer(previo), ...agregado })
}

export interface IngestaMetaInput {
  nombre: string; apellido?: string; telefono?: string; email?: string; rut?: string
  motivo?: string; tratamiento?: string; camposExtra?: string
  leadgenId: string; formId?: string; adId?: string; adsetId?: string; campaignId?: string; pageId?: string
}
// Serializa ingestas CONCURRENTES del mismo leadgen (webhook nativo + intake de Make a
// la vez, o reintento de Meta): el check de idempotencia es findFirst→create y sin esto
// dos entregas simultáneas creaban dos leads. Mutex en memoria por proceso (misma
// suposición de instancia única que el rate-limit; el índice único en BD requeriría migración).
const ingestasEnCurso = new Map<string, Promise<unknown>>()

export async function ingestarLeadMeta(db: TenantClient, input: IngestaMetaInput, ctx?: { ip?: string; userAgent?: string }) {
  const leadgenKey = clean(input.leadgenId)
  if (!leadgenKey) throw badRequest('Falta el leadgenId del formulario Meta.')
  const previa = ingestasEnCurso.get(leadgenKey)
  if (previa) await previa.catch(() => undefined)
  const p = ingestarLeadMetaInterno(db, input, ctx)
  ingestasEnCurso.set(leadgenKey, p)
  try {
    return await p
  } finally {
    if (ingestasEnCurso.get(leadgenKey) === p) ingestasEnCurso.delete(leadgenKey)
  }
}

async function ingestarLeadMetaInterno(db: TenantClient, input: IngestaMetaInput, ctx?: { ip?: string; userAgent?: string }) {
  const leadgenId = clean(input.leadgenId)
  if (!leadgenId) throw badRequest('Falta el leadgenId del formulario Meta.')
  const utmCampaign = clean(input.campaignId), utmTerm = clean(input.adsetId), utmContent = clean(input.adId)

  // Idempotencia: Meta puede reenviar el mismo evento. Si ya existe un lead con
  // este leadgenId, no se crea otro ni se toca (no-op).
  const yaExiste = await db.lead.findFirst({ where: { leadgenId }, select: { id: true } })
  if (yaExiste) return { lead: yaExiste, reconciliado: false, duplicado: true }

  // Dedup/reconciliación + REINGRESO: si la persona ya existe (WhatsApp/landing/otro
  // canal, incluso convertida), NO se duplica; se registra el reingreso (sube al
  // tope + historial + regla de estado) y se completan los datos faltantes.
  const existente = await buscarLeadParaReserva(db, { telefono: input.telefono, email: input.email, rut: input.rut }, { incluirConvertidos: true })
  if (existente) {
    // Reentrega del MISMO leadgen de una persona cuya llave quedó en otro leadgenId
    // (el check de arriba no la ve): no-op para no apilar toques/notas duplicadas.
    if (existente.ultimoLeadgenId === leadgenId) return { lead: { id: existente.id }, reconciliado: false, duplicado: true }
    // Nueva captura META_FORM: ¿abre reingreso (fuera de la ventana de 7 días u otro
    // flujo) o cae en el ciclo vigente (mismo flujo, dentro de ventana)?
    const nuevoCiclo = abreReingreso(existente, 'META_FORM')
    const reingreso = await construirReingreso(db, existente, {
      origen: 'META_FORM', campana: utmCampaign, leadgenId,
      formId: input.formId, adId: input.adId, adsetId: input.adsetId, campaignId: input.campaignId,
      utmSource: 'meta', utmMedium: 'paid', utmCampaign, utmTerm, utmContent,
    }, { nuevoCiclo })
    const data: Record<string, unknown> = {
      ...reingreso,
      notas: { create: { tipo: 'SISTEMA', texto: nuevoCiclo
        ? `Reingreso: Formulario Meta (leadgen ${leadgenId}${input.formId ? `, form ${input.formId}` : ''}). Toque #${(existente.vecesIngresado ?? 1) + 1}.`
        : `Nueva captura Formulario Meta dentro del ciclo vigente (leadgen ${leadgenId}). Sin nuevo reingreso.` } },
    }
    if (!existente.leadgenId) data.leadgenId = leadgenId // atar la llave sin pisar otra existente
    // Formulario del último toque (el runner de backfill pondrá `campana`=form_id si falta).
    if (clean(input.formId)) data.formularioId = clean(input.formId)
    if (!existente.telefono && clean(input.telefono)) data.telefono = clean(input.telefono)
    if (!existente.email && clean(input.email)) data.email = clean(input.email)
    if (!existente.rut && clean(input.rut)) data.rut = clean(input.rut)
    if (!existente.apellido && clean(input.apellido)) data.apellido = clean(input.apellido)
    if (!existente.utmCampaign && utmCampaign) data.utmCampaign = utmCampaign
    if (!existente.utmTerm && utmTerm) data.utmTerm = utmTerm
    if (!existente.utmContent && utmContent) data.utmContent = utmContent
    const extra = fusionarCamposExtra(existente.camposExtra, input.camposExtra)
    if (extra) data.camposExtra = extra
    // El plazo es lo último que respondió. Las piezas, en cambio, recepción las edita a mano:
    // solo se reemplazan si están vacías o siguen siendo lo que salió del formulario anterior.
    const nuevas = derivarRespuestasLead(input.camposExtra)
    if (nuevas.plazoTratamiento) data.plazoTratamiento = nuevas.plazoTratamiento
    const piezasActuales = existente.piezasReemplazar?.trim()
    if (nuevas.piezasReemplazar && (!piezasActuales || piezasActuales === derivarRespuestasLead(existente.camposExtra).piezasReemplazar)) {
      data.piezasReemplazar = nuevas.piezasReemplazar
    }
    const lead = await db.lead.update({ where: { id: existente.id }, data })
    // Reingreso de un contacto del Formulario Instantáneo → reingresa al embudo de
    // CRM en Meta con el evento "lead" (event_id por ciclo, no se deduplica).
    void dispararEtapaCrmMeta(db, lead.id, 'lead')
    return { lead, reconciliado: true, reingreso: true }
  }

  // Nuevo lead del formulario Meta. NO se emite el evento "Lead" por CAPI: Meta ya
  // lo contó al enviarse el formulario (evitar doble conteo). El evento Schedule se
  // dispara luego, al pasar a AGENDADO, ya atado al leadgen_id.
  const respuestas = derivarRespuestasLead(input.camposExtra)
  const lead = await crearLead(db, {
    nombre: input.nombre, apellido: input.apellido, telefono: input.telefono, email: input.email, rut: input.rut,
    motivo: input.motivo, tratamiento: input.tratamiento, camposExtra: input.camposExtra,
    piezasReemplazar: respuestas.piezasReemplazar, plazoTratamiento: respuestas.plazoTratamiento,
    origen: 'META_FORM', leadgenId,
    formularioId: input.formId,
    // Sin campaña real → el FORMULARIO es la "campaña" (se ve como chip y se renombra/filtra).
    campana: utmCampaign ?? clean(input.formId) ?? undefined,
    utmSource: 'meta', utmMedium: 'paid',
    utmCampaign: utmCampaign ?? undefined, utmTerm: utmTerm ?? undefined, utmContent: utmContent ?? undefined,
  }, { ip: ctx?.ip, userAgent: ctx?.userAgent, emitirMeta: false })
  return { lead, reconciliado: false }
}

// ── Gestión (admin) ───────────────────────────────────────────────────────────

export async function actualizarLead(db: TenantClient, actor: JwtPayload, id: string, body: Record<string, unknown>) {
  const existing = await db.lead.findUnique({ where: { id }, select: { id: true, estado: true, citaId: true, fechaAgenda: true } })
  if (!existing) throw notFound('Lead no encontrado')
  const data: Record<string, unknown> = {}
  for (const k of ['nombre', 'apellido', 'telefono', 'email', 'rut', 'motivo', 'tratamiento', 'piezasReemplazar', 'tiempoDesdePerdida', 'campana', 'agendaFuente', 'responsableId'] as const) {
    if (body[k] !== undefined) data[k] = body[k] ? String(body[k]).trim() : null
  }
  if (body.fechaAgenda !== undefined) { const d = body.fechaAgenda ? new Date(String(body.fechaAgenda)) : null; data.fechaAgenda = d && !Number.isNaN(d.getTime()) ? d : null }
  if (body.asistio !== undefined) data.asistio = body.asistio === null ? null : Boolean(body.asistio)
  if (body.plazoTratamiento !== undefined) {
    if (body.plazoTratamiento === null || body.plazoTratamiento === '') data.plazoTratamiento = null
    else if (esPlazoTratamiento(body.plazoTratamiento)) data.plazoTratamiento = body.plazoTratamiento
    else throw badRequest(`Plazo inválido. Use: ${PLAZOS_TRATAMIENTO.join(', ')} o vacío`)
  }
  data.ultimaGestionAt = new Date() // toda edición manual cuenta como gestión
  let cambioEstado: string | null = null
  if (typeof body.estado === 'string') {
    if (!ESTADOS.includes(body.estado)) throw badRequest(`Estado inválido. Use: ${ESTADOS.join(', ')}`)
    if (body.estado !== existing.estado) { data.estado = body.estado; cambioEstado = body.estado }
  }
  // Al pasar a AGENDADO sin fecha explícita: usar la de la cita vinculada si existe,
  // para tener event_time preciso y poder cerrar la reportería de asistencia.
  if (cambioEstado === 'AGENDADO' && data.fechaAgenda === undefined && !existing.fechaAgenda && existing.citaId) {
    const cita = await db.cita.findUnique({ where: { id: existing.citaId }, select: { fecha: true } })
    if (cita?.fecha) data.fechaAgenda = cita.fecha
  }
  const lead = await db.lead.update({ where: { id }, data })
  if (cambioEstado) {
    await db.leadNota.create({ data: { leadId: id, tipo: 'ESTADO', texto: `Estado → ${cambioEstado}`, autorId: actor.sub, autorNombre: actorName(actor) } })
  }
  // Si pasó a AGENDADO (marca manual), dispara Schedule a Meta (idempotente, no bloquea).
  if (cambioEstado === 'AGENDADO') void dispararScheduleMeta(db, lead as ScheduleLead)
  // Evento de etapa al CRM de Meta por CADA cambio de estado (Contactado/Agendado/Cliente).
  const eventoCrm = cambioEstado ? CRM_ETAPA_EVENTO[cambioEstado] : null
  if (eventoCrm) void dispararEtapaCrmMeta(db, id, eventoCrm)
  return lead
}

// Conversión AUTOMÁTICA del embudo: marca un lead CONVERTIDO porque su paciente registró un
// cobro pagado — el momento comercialmente real de la conversión. Va por EL MISMO camino que
// el cambio manual de estado (`actualizarLead`, arriba): escribe estado=CONVERTIDO + nota
// ESTADO y dispara "customer" a Meta vía `dispararEtapaCrmMeta`, que CONSERVA su guard
// (customer solo si el lead está CONVERTIDO, solo leads de Meta Form con leadgenId, idempotente
// por ciclo). NO es un camino paralelo que saltee guards.
//
// Best-effort: NUNCA lanza (el cobro ya se registró) ni bloquea la operación del cobro;
// loguea + Sentry si algo falla (no un catch vacío) — mismo criterio que aprendimos con Google.
//
// ANULACIÓN posterior del cobro: NO revierte el lead. La conversión es un HITO comercial (fue
// cliente al menos una vez), no un estado que siga el saldo; revertir emitiría ruido a Meta y
// no existe evento de "des-conversión". Decisión deliberada — no automatizar la vuelta atrás.
export async function marcarConvertidoPorCobro(db: TenantClient, pacienteId: string | null | undefined, actorNombre?: string): Promise<void> {
  if (!pacienteId) return
  let leadId: string
  try {
    // 1) Lead ya vinculado al paciente, aún no CONVERTIDO.
    const lead = await db.lead.findFirst({
      where: { pacienteId, estado: { not: 'CONVERTIDO' } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    })
    if (lead) {
      leadId = lead.id
    } else {
      // 2) Sin lead vinculado: si el paciente NO tiene ningún lead atado (no es 2do cobro de
      //    un ya convertido), intentar el match por identidad (teléfono/correo/RUT). Si hay UNO
      //    inequívoco, se vincula y se convierte emitiendo a Meta (es reciente). Si hay varios
      //    (familia), NO adivina: queda el aviso en la ficha para resolución manual.
      const tieneLead = await db.lead.findFirst({ where: { pacienteId }, select: { id: true } })
      if (tieneLead) return
      const pac = await db.paciente.findUnique({ where: { id: pacienteId }, select: { telefono: true, email: true, rut: true } })
      // telEstricto: es una escritura automática (vincula + convierte) → número completo.
      const matches = pac ? await leadsSinVincularPorIdentidad(db, pac.telefono, pac.email, pac.rut, { telEstricto: true }) : []
      if (matches.length !== 1) return
      leadId = matches[0].id
      await db.lead.update({ where: { id: leadId }, data: { pacienteId } })
    }
    // El cambio de estado se AWAITEA (consistencia inmediata del embudo); es local y barato.
    await db.lead.update({ where: { id: leadId }, data: { estado: 'CONVERTIDO', ultimaGestionAt: new Date() } })
    await db.leadNota.create({ data: { leadId, tipo: 'ESTADO', texto: 'Estado → CONVERTIDO (automático: cobro pagado del paciente)', autorNombre: actorNombre ?? 'Sistema' } }).catch(() => {})
  } catch (e) {
    log.error('crm: no se pudo marcar CONVERTIDO por cobro pagado', { pacienteId, err: serializeError(e) })
    captureError(e instanceof Error ? e : new Error(String(e)), { route: 'marcarConvertidoPorCobro' })
    return
  }
  // Emisión "customer" a Meta: MISMO emisor + guard que el cambio manual (dispararEtapaCrmMeta,
  // que solo emite si el lead está CONVERTIDO, es de Meta Form y no se envió aún). Fire-and-forget
  // para NO bloquear el cobro con una llamada de red — pero NO silenciosa: log + Sentry si Meta
  // la rechaza. No se toca el emisor ni sus guards.
  void dispararEtapaCrmMeta(db, leadId, 'customer')
    .then((r) => {
      if (r.estado === 'error') {
        log.error('crm: evento "customer" rechazado por Meta al convertir por cobro', { leadId, error: r.error })
        captureError(new Error(`customer rechazado por Meta al convertir lead ${leadId}: ${r.error ?? 'sin detalle'}`), { route: 'marcarConvertidoPorCobro' })
      }
    })
    .catch((e) => {
      log.error('crm: falló la emisión "customer" al convertir por cobro', { leadId, err: serializeError(e) })
      captureError(e instanceof Error ? e : new Error(String(e)), { route: 'marcarConvertidoPorCobro' })
    })
}

// ── Vínculo lead ↔ paciente por identidad (teléfono normalizado / RUT) ──────────
// El vínculo lead→paciente se pierde cuando la recepción crea la ficha desde cero en vez de
// convertir el lead. Estas funciones lo reconstruyen por identidad: teléfono (misma
// normalización del CRM, telCanonico → últimos 8 dígitos) o RUT (agnóstico al formato).

// Clave de teléfono para el match: últimos 8 dígitos, SOLO si es un número chileno completo.
export function telKey(t?: string | null): string | null {
  const k = telCanonico(t)
  return k && k.length === 8 ? k : null
}
// Clave de RUT: dígitos + K, sin puntos ni guion. Requiere el largo de un RUT real.
export function rutKey(r?: string | null): string | null {
  const k = (r ?? '').toLowerCase().replace(/[^0-9k]/g, '')
  return k.length >= 7 ? k : null
}
const mismaIdentidad = (a: { telefono: string | null; email?: string | null; rut: string | null }, tk: string | null, ek: string | null, rk: string | null): boolean =>
  (!!tk && telKey(a.telefono) === tk) || (!!ek && emailCanonico(a.email) === ek) || (!!rk && rutKey(a.rut) === rk)

// Leads SIN pacienteId que coinciden por teléfono, EMAIL o RUT con la identidad dada.
// (Muchos leads de Meta traen email pero el teléfono vino en otro formato o sin RUT, así
// que el email es clave para no perder la atribución.)
// `telEstricto`: el teléfono compara por NÚMERO COMPLETO (no últimos-8). Es el modo de
// las ESCRITURAS AUTOMÁTICAS (autolink, convertir por cobro): últimos-8 confundía un
// móvil con un fijo que compartieran esos dígitos y vinculaba a la persona equivocada.
// Las sugerencias manuales (aviso de la ficha) siguen con últimos-8 para no perder recall.
export async function leadsSinVincularPorIdentidad(db: TenantClient, telefono: string | null, email: string | null, rut: string | null, opts?: { telEstricto?: boolean }) {
  const tk = telKey(telefono), ek = emailCanonico(email), rk = rutKey(rut)
  const tkFull = telCanonicoFull(telefono)
  if (!tk && !ek && !rk) return []
  // El match por teléfono/email no se puede expresar en SQL (normalización), así que se traen
  // los leads sin vincular con teléfono/email/RUT y se filtra en memoria (son pocos).
  const candidatos = await db.lead.findMany({
    where: { pacienteId: null, OR: [{ telefono: { not: null } }, { email: { not: null } }, { rut: { not: null } }] },
    select: { id: true, nombre: true, apellido: true, telefono: true, email: true, rut: true, estado: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  })
  if (!opts?.telEstricto) return candidatos.filter((l) => mismaIdentidad(l, tk, ek, rk))
  return candidatos.filter((l) =>
    (!!tkFull && telCanonicoFull(l.telefono) === tkFull) ||
    (!!ek && emailCanonico(l.email) === ek) ||
    (!!rk && rutKey(l.rut) === rk))
}

// Clasifica leads SIN pacienteId contra los pacientes existentes (por RUT / email /
// teléfono) en INEQUÍVOCOS (un solo candidato, llave fuerte) y DUDOSOS (varios candidatos
// o teléfono compartido entre leads = ¿familia?). Pura (sin DB): la usan el script de
// reconciliación y el cron, para no divergir en las reglas de match.
export interface IdentMatch { id: string; telefono: string | null; email: string | null; rut: string | null }
export function clasificarVinculosHuerfanos<P extends IdentMatch, L extends IdentMatch>(pacientes: P[], leadsSin: L[]): { inequivocos: { lead: L; pacienteId: string; via: string }[]; dudosos: { lead: L; motivo: string }[] } {
  const pushMap = <K, V>(m: Map<K, V[]>, k: K, v: V) => { const a = m.get(k) ?? []; a.push(v); m.set(k, a) }
  // Teléfono por NÚMERO COMPLETO (telCanonicoFull, no últimos-8): esta clasificación la
  // consume el cron que auto-vincula sin revisión humana; últimos-8 mezclaba móviles y
  // fijos. Los que ya no matchean caen al aviso manual de la ficha, no se pierden.
  const porTel = new Map<string, P[]>(), porRut = new Map<string, P[]>(), porEmail = new Map<string, P[]>()
  for (const p of pacientes) {
    const tk = telCanonicoFull(p.telefono); if (tk) pushMap(porTel, tk, p)
    const rk = rutKey(p.rut); if (rk) pushMap(porRut, rk, p)
    const ek = emailCanonico(p.email); if (ek) pushMap(porEmail, ek, p)
  }
  const leadsPorTel = new Map<string, number>()
  for (const l of leadsSin) { const tk = telCanonicoFull(l.telefono); if (tk) leadsPorTel.set(tk, (leadsPorTel.get(tk) ?? 0) + 1) }

  const inequivocos: { lead: L; pacienteId: string; via: string }[] = []
  const dudosos: { lead: L; motivo: string }[] = []
  for (const l of leadsSin) {
    const tk = telCanonicoFull(l.telefono), ek = emailCanonico(l.email), rk = rutKey(l.rut)
    const cRut = rk ? porRut.get(rk) ?? [] : []
    const cEmail = ek ? porEmail.get(ek) ?? [] : []
    const cTel = tk ? porTel.get(tk) ?? [] : []
    const cand = [...new Map([...cRut, ...cEmail, ...cTel].map((p) => [p.id, p])).values()]
    if (cand.length === 0) continue
    if (cand.length > 1) { dudosos.push({ lead: l, motivo: `coincide con ${cand.length} pacientes` }); continue }
    const p = cand[0]
    if (cRut.some((x) => x.id === p.id)) inequivocos.push({ lead: l, pacienteId: p.id, via: 'RUT' })
    else if (cEmail.some((x) => x.id === p.id)) inequivocos.push({ lead: l, pacienteId: p.id, via: 'correo' })
    else if ((leadsPorTel.get(tk!) ?? 0) > 1) dudosos.push({ lead: l, motivo: `mismo teléfono que otros ${(leadsPorTel.get(tk!) ?? 1) - 1} lead(s) sin vincular (¿familia?)` })
    else inequivocos.push({ lead: l, pacienteId: p.id, via: 'teléfono' })
  }
  return { inequivocos, dudosos }
}

// Vincula un lead a un paciente. ⚠️ Si el paciente YA tiene un cobro pagado, marca el lead
// CONVERTIDO pero DIRECTO en la base, SIN pasar por el emisor de etapas (dispararEtapaCrmMeta):
// es una conversión PASADA y emitirla la rechazaría el clamp de 7 días de Meta o la aplastaría
// a ~6 días atrás inflando las conversiones del día (mismo motivo que el backfill de
// conversiones). NO "arreglar" esto agregando la emisión.
export async function vincularLeadPaciente(db: TenantClient, leadId: string, pacienteId: string, opts?: { autorNombre?: string; motivo?: string }): Promise<{ convertido: boolean }> {
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { estado: true } })
  if (!lead) return { convertido: false }
  const yaPago = await db.cobro.findFirst({ where: { pacienteId, estado: 'PAGADO', anulado: false }, select: { id: true } })
  const convertido = Boolean(yaPago) && lead.estado !== 'CONVERTIDO'
  const data: Record<string, unknown> = { pacienteId, ultimaGestionAt: new Date() }
  if (convertido) data.estado = 'CONVERTIDO' // conversión histórica: escritura DIRECTA, SIN emitir a Meta
  await db.lead.update({ where: { id: leadId }, data })
  const suf = opts?.motivo ? ` · ${opts.motivo}` : ''
  await db.leadNota.create({
    data: {
      leadId, tipo: convertido ? 'ESTADO' : 'SISTEMA', autorNombre: opts?.autorNombre ?? 'Sistema',
      texto: convertido
        ? `Vinculado al paciente y marcado CONVERTIDO (cobro pagado previo; SIN emisión a Meta)${suf}`
        : `Vinculado al paciente por coincidencia de identidad${suf}`,
    },
  }).catch(() => {})
  return { convertido }
}

// Autovínculo al CREAR una ficha: si hay EXACTAMENTE un lead sin vincular que coincide, se
// vincula solo. Si hay varios (familias con el mismo teléfono) NO adivina: se dejan sin
// vincular y la ficha muestra el aviso para elegir. Best-effort: no rompe el alta del paciente.
export async function autolinkLeadAlCrearPaciente(db: TenantClient, paciente: { id: string; telefono: string | null; email?: string | null; rut: string | null }): Promise<{ vinculado: boolean; ambiguos: number }> {
  try {
    // telEstricto: vínculo automático → número completo (los ambiguos caen al aviso de la ficha).
    const matches = await leadsSinVincularPorIdentidad(db, paciente.telefono, paciente.email ?? null, paciente.rut, { telEstricto: true })
    if (matches.length === 1) {
      await vincularLeadPaciente(db, matches[0].id, paciente.id, { motivo: 'coincidencia al crear la ficha' })
      return { vinculado: true, ambiguos: 0 }
    }
    return { vinculado: false, ambiguos: matches.length } // 0 = sin match · >1 = ambiguo (aviso en la ficha)
  } catch (e) {
    log.error('crm: autolink lead→paciente falló al crear la ficha', { pacienteId: paciente.id, err: serializeError(e) })
    return { vinculado: false, ambiguos: 0 }
  }
}

// Sugerencias para el aviso de la ficha: leads sin vincular que coinciden con el paciente.
export async function sugerenciasVinculoLead(db: TenantClient, pacienteId: string) {
  const p = await db.paciente.findUnique({ where: { id: pacienteId }, select: { telefono: true, email: true, rut: true } })
  if (!p) return { leads: [] }
  const matches = await leadsSinVincularPorIdentidad(db, p.telefono, p.email, p.rut)
  return {
    leads: matches.map((l) => ({
      id: l.id, nombre: `${l.nombre ?? ''} ${l.apellido ?? ''}`.trim() || l.id.slice(-6),
      telefono: l.telefono, estado: l.estado, createdAt: l.createdAt.toISOString(),
    })),
  }
}

// Vínculo MANUAL desde el aviso de la ficha: valida que el lead esté sin vincular y coincida
// por identidad con el paciente (no se aceptan vínculos arbitrarios), y lo vincula.
export async function vincularLeadSugerido(db: TenantClient, actor: JwtPayload, pacienteId: string, leadId: string): Promise<{ convertido: boolean }> {
  const p = await db.paciente.findUnique({ where: { id: pacienteId }, select: { id: true, telefono: true, email: true, rut: true } })
  if (!p) throw notFound('Paciente no encontrado')
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { id: true, pacienteId: true, telefono: true, email: true, rut: true } })
  if (!lead) throw notFound('Lead no encontrado')
  if (lead.pacienteId) throw badRequest('Ese lead ya está vinculado a un paciente.')
  if (!mismaIdentidad(lead, telKey(p.telefono), emailCanonico(p.email), rutKey(p.rut))) throw badRequest('El lead no coincide por teléfono, correo ni RUT con este paciente.')
  return vincularLeadPaciente(db, leadId, pacienteId, { autorNombre: actorName(actor), motivo: 'vínculo manual desde la ficha' })
}

export async function agregarNota(db: TenantClient, actor: JwtPayload, id: string, texto: string) {
  if (!texto?.trim()) throw badRequest('La nota no puede quedar vacía')
  const existing = await db.lead.findUnique({ where: { id }, select: { id: true } })
  if (!existing) throw notFound('Lead no encontrado')
  const nota = await db.leadNota.create({ data: { leadId: id, tipo: 'NOTA', texto: texto.trim(), autorId: actor.sub, autorNombre: actorName(actor) } })
  await db.lead.update({ where: { id }, data: { ultimaGestionAt: new Date() } }) // agregar nota = gestión
  return nota
}

// Datos del lead que necesitamos para resolver/crear su paciente.
type LeadPaciente = { pacienteId: string | null; nombre: string; apellido: string | null; telefono: string | null; email: string | null; rut: string | null; motivo: string | null }

// Reutiliza el paciente del lead: por vínculo previo, por RUT o por teléfono; si
// no hay coincidencia, lo crea (numeración desde 1000). Devuelve si fue creado.
async function pacienteDesdeLead(db: TenantClient, lead: LeadPaciente): Promise<{ id: string; creado: boolean }> {
  if (lead.pacienteId) {
    const p = await db.paciente.findUnique({ where: { id: lead.pacienteId }, select: { id: true } })
    if (p) return { id: p.id, creado: false }
  }
  if (lead.rut) {
    const p = await db.paciente.findFirst({ where: { rut: lead.rut }, select: { id: true } })
    if (p) return { id: p.id, creado: false }
  }
  const dig = (lead.telefono ?? '').replace(/\D/g, '')
  if (dig) {
    const cands = await db.paciente.findMany({ where: { telefono: { not: null } }, select: { id: true, telefono: true } })
    const hit = cands.find((c) => (c.telefono ?? '').replace(/\D/g, '') === dig)
    if (hit) return { id: hit.id, creado: false }
  }
  const p = await db.$transaction(async (tx) => {
    const numero = await siguienteNumero(tx, 'paciente')
    return tx.paciente.create({
      data: {
        numero,
        nombre: lead.nombre, apellido: lead.apellido || '—', telefono: lead.telefono || null,
        email: lead.email || null, rut: lead.rut || null, observaciones: lead.motivo || null, activo: true,
      },
      select: { id: true },
    })
  })
  return { id: p.id, creado: true }
}

export async function convertirEnPaciente(db: TenantClient, actor: JwtPayload, id: string) {
  const lead = await db.lead.findUnique({ where: { id } })
  if (!lead) throw notFound('Lead no encontrado')
  const { id: pacienteId, creado } = await pacienteDesdeLead(db, lead)
  if (!creado && lead.pacienteId === pacienteId) return { pacienteId, yaExistia: true }
  // "Solo crear paciente" es administrativo (registrar la ficha para agendar/atender),
  // NO una conversión del embudo: se vincula el paciente y se CONSERVA el estado del
  // lead. NO se marca CONVERTIDO ni se dispara "customer" (eso es solo cuando el lead
  // pasa deliberadamente a CONVERTIDO vía el estado, que emite customer con su guard).
  await db.lead.update({ where: { id }, data: { pacienteId, ultimaGestionAt: new Date() } })
  await db.leadNota.create({ data: { leadId: id, tipo: 'SISTEMA', texto: creado ? 'Paciente creado desde el lead' : 'Vinculado a paciente existente', autorId: actor.sub, autorNombre: actorName(actor) } })
  return { pacienteId, yaExistia: !creado }
}

export interface AgendarLeadInput { doctorId: string; fecha: string; duracion?: number; tipo?: string; notas?: string; sobrecupo?: boolean }

// Agenda una hora para el lead: crea/reutiliza el paciente y crea la cita (con
// control de solapamiento y bloqueos vía crearCita), y deja el lead vinculado y
// en estado AGENDADO con la fecha de la cita.
export async function agendarLead(db: TenantClient, actor: JwtPayload, id: string, input: AgendarLeadInput) {
  const lead = await db.lead.findUnique({ where: { id } })
  if (!lead) throw notFound('Lead no encontrado')
  if (!input.doctorId || !input.fecha) throw badRequest('Selecciona profesional, fecha y hora')

  const { id: pacienteId } = await pacienteDesdeLead(db, lead)
  const cita = await crearCita(db, actorName(actor), {
    pacienteId, doctorId: input.doctorId, fecha: input.fecha,
    duracion: input.duracion, tipo: input.tipo || lead.tratamiento || 'CONSULTA',
    notas: input.notas ?? (lead.motivo || null), sobrecupo: input.sobrecupo,
  })

  const cuando = new Date(cita.inicio).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'medium', timeStyle: 'short' })
  await db.lead.update({
    where: { id },
    data: {
      pacienteId, citaId: cita.id, fechaAgenda: new Date(cita.inicio), agendaFuente: 'CRM',
      estado: lead.estado === 'CONVERTIDO' ? lead.estado : 'AGENDADO', ultimaGestionAt: new Date(),
    },
  })
  await db.leadNota.create({ data: { leadId: id, tipo: 'SISTEMA', texto: `Hora agendada: ${cuando}${cita.doctor ? ` · ${cita.doctor}` : ''}`, autorId: actor.sub, autorNombre: actorName(actor) } })

  // Evento "Schedule" a Meta (conversión: el lead agendó, aunque sea por recepción).
  // Idempotente y sin bloquear la respuesta; usa la fecha de la cita como event_time.
  void dispararScheduleMeta(db, { ...lead, fechaAgenda: new Date(cita.inicio) } as ScheduleLead)
  // Etapa "Agendado" al CRM de Meta (la de optimización). Idempotente; no bloquea.
  void dispararEtapaCrmMeta(db, id, 'Schedule')
  return { pacienteId, citaId: cita.id, inicio: cita.inicio }
}

// ── Backfill (one-off): reenvía Schedule a los AGENDADO pendientes ────────────
// Omite los que no tienen NINGUNA clave de match usable (email/teléfono/fbc/fbp/
// externalId real). Idempotente: dispararScheduleMeta salta los ya enviados.
export interface BackfillScheduleResumen {
  total: number; enviados: number; omitidos: number; errores: number
  omitidosIds: string[]
}
export async function backfillSchedule(db: TenantClient): Promise<BackfillScheduleResumen> {
  const cfg = await getMetaConfig(db)
  if (!metaHabilitado(cfg)) throw badRequest('Meta no está configurado o habilitado en esta clínica.')
  const leads = await db.lead.findMany({ where: { estado: 'AGENDADO', scheduleCapiEnviado: false } })
  let enviados = 0, omitidos = 0, errores = 0
  const omitidosIds: string[] = []
  for (const l of leads) {
    if (!tieneMatchKeys(l)) { omitidos++; omitidosIds.push(l.id); continue }
    const r = await dispararScheduleMeta(db, l as ScheduleLead, cfg)
    if (r === 'enviado') enviados++
    else if (r === 'error' || r === 'sin-config') errores++
    // 'ya' no debería ocurrir (el where filtra scheduleCapiEnviado=false), pero no suma a nada.
  }
  return { total: leads.length, enviados, omitidos, errores, omitidosIds }
}

// Backfill del evento CRM "Schedule" para leads del Formulario Instantáneo que ya
// están AGENDADO pero nunca lo dispararon (p. ej. agendaron online, cuando el path
// no miraba el origen). También CORRIGE el daño de reingreso que dejó ese path: quita
// del historial los toques AGENDA_ONLINE (que no eran reingresos), recalcula
// vecesIngresado y restaura ultimoLeadgenId/ultimoOrigen desde el último toque real.
export interface BackfillCrmResumen { total: number; enviados: number; corregidos: number; omitidos: number; errores: number; detalleErrores: string[] }
export async function backfillCrmSchedule(db: TenantClient): Promise<BackfillCrmResumen> {
  const cfg = await getMetaCrmConfig(db)
  if (!crmMetaHabilitado(cfg)) throw badRequest('La integración de CRM con Meta no está configurada en esta clínica.')
  // Candidatos: AGENDADO que fueron leads de Meta Form. Se incluyen aunque el
  // leadgenId BASE se haya perdido en el reingreso (se recupera del historial /
  // ultimoLeadgenId). "Sin Schedule CRM" se mide por metaCrmEtapas, NUNCA por
  // scheduleCapiEnviado (ese es true por el Schedule landing).
  const leads = await db.lead.findMany({
    where: {
      estado: 'AGENDADO',
      OR: [
        { leadgenId: { not: null } },
        { ultimoLeadgenId: { not: null } },
        { metaCrmEtapas: { contains: 'lead' } }, // ya emitió "lead" → era Meta Form
        { ingresos: { contains: 'leadgenId' } },  // el historial guarda el leadgenId de algún toque
      ],
    },
  })
  let enviados = 0, corregidos = 0, omitidos = 0, errores = 0
  const detalleErrores: string[] = []
  for (const l of leads) {
    // "Sin Schedule CRM" se mide por metaCrmEtapas / crmScheduleEnviado, NUNCA por
    // scheduleCapiEnviado (ese es del Schedule landing). Un Schedule ya marcado PERO
    // con cita a FUTURO probablemente fue RECHAZADO por Meta (event_time futuro, bug
    // ya corregido) → se REENVÍA forzado con el event_time corregido. Los que ya
    // tienen Schedule y NO tienen cita futura (aceptados, ej. Roberto) se omiten.
    const tieneSchedule = /schedule/i.test(l.metaCrmEtapas ?? '')
    const citaFutura = l.fechaAgenda != null && new Date(l.fechaAgenda).getTime() > Date.now()
    const reenvioForzado = tieneSchedule && citaFutura
    if (tieneSchedule && !reenvioForzado) { omitidos++; continue }
    // leadgenId efectivo: el base, o el recuperado del historial / ultimoLeadgenId.
    const ingresos = parseIngresos(l.ingresos) as { origen?: string; campana?: string; leadgenId?: string }[]
    const leadgen = l.leadgenId ?? ingresos.map((e) => e?.leadgenId).find(Boolean) ?? l.ultimoLeadgenId ?? null
    if (!leadgen) { omitidos++; continue } // no era un lead de Meta Form → no aplica

    // 1) Corrige: restaura el leadgenId base (si se perdió), limpia los toques
    // AGENDA_ONLINE (no eran reingresos), recalcula vecesIngresado y restaura ultimo*.
    const limpios = ingresos.filter((e) => e?.origen !== 'AGENDA_ONLINE')
    const vecesReal = Math.max(1, limpios.length || 1)
    const ultimoReal = limpios[limpios.length - 1]
    const dataFix: Record<string, unknown> = {}
    if (l.leadgenId !== leadgen) dataFix.leadgenId = leadgen // restaura el base perdido → dispararEtapaCrmMeta lo usa
    if ((l.vecesIngresado ?? 1) !== vecesReal) dataFix.vecesIngresado = vecesReal
    if (limpios.length !== ingresos.length) dataFix.ingresos = JSON.stringify(limpios)
    if (l.ultimoLeadgenId !== leadgen) dataFix.ultimoLeadgenId = leadgen
    if (ultimoReal?.origen && l.ultimoOrigen !== ultimoReal.origen) dataFix.ultimoOrigen = ultimoReal.origen
    if (Object.keys(dataFix).length > 0) { await db.lead.update({ where: { id: l.id }, data: dataFix }).catch(() => {}); corregidos++ }

    // 2) Dispara (o reenvía forzado) el Schedule CRM con el event_time corregido.
    const r = await dispararEtapaCrmMeta(db, l.id, 'Schedule', cfg, { force: reenvioForzado })
    if (r.estado === 'enviado') enviados++
    else if (r.estado === 'ya' || r.estado === 'sin-leadgen') omitidos++
    else { errores++; detalleErrores.push(`${l.nombre ?? l.id.slice(-6)}: ${r.error ?? r.estado}`) }
  }
  return { total: leads.length, enviados, corregidos, omitidos, errores, detalleErrores }
}

export async function eliminarLead(db: TenantClient, id: string) {
  const existing = await db.lead.findUnique({ where: { id }, select: { id: true } })
  if (!existing) throw notFound('Lead no encontrado')
  await db.lead.delete({ where: { id } })
}

// FIX C: fusiona leads duplicados (misma persona por teléfono/email normalizado).
// El canónico es el META_FORM (con leadgenId); absorbe del duplicado la cita real
// (citaId/pacienteId/fechaAgenda) y los datos faltantes, mueve sus notas y lo borra.
export interface MergeDuplicadosResumen { grupos: number; fusionados: number; detalle: string[] }
export async function fusionarLeadsDuplicados(db: TenantClient): Promise<MergeDuplicadosResumen> {
  const leads = await db.lead.findMany({ orderBy: { createdAt: 'asc' } })
  // Agrupa por identidad: teléfono canónico, o email si no hay teléfono.
  const grupos = new Map<string, typeof leads>()
  for (const l of leads) {
    // Clave ESTRICTA (número completo, no últimos-8): fusionar + borrar es irreversible, así que
    // no debe colapsar dos personas distintas que compartan los últimos 8 dígitos.
    const key = telCanonicoFull(l.telefono) ?? emailCanonico(l.email)
    if (!key) continue
    const arr = grupos.get(key) ?? []
    arr.push(l); grupos.set(key, arr)
  }
  let gruposConDup = 0, fusionados = 0
  const detalle: string[] = []
  for (const [, grupoCompleto] of grupos) {
    if (grupoCompleto.length < 2) continue
    // Guard de NOMBRE: dos personas de la misma familia comparten teléfono/email (mamá
    // e hijo es frecuente en dental). Si los nombres difieren, NO se fusiona (borrar es
    // irreversible); queda reportado como dudoso para resolución manual.
    const nombreDe = (l: { nombre?: string | null; apellido?: string | null }) => norm(`${l.nombre ?? ''} ${l.apellido ?? ''}`.trim())
    const base = grupoCompleto[0]
    const arr = grupoCompleto.filter((l) => {
      const a = nombreDe(l), b = nombreDe(base)
      return !a || !b || a === b || a.startsWith(b) || b.startsWith(a)
    })
    const dudosos = grupoCompleto.length - arr.length
    if (dudosos > 0) detalle.push(`${base.nombre ?? base.id.slice(-6)}: ${dudosos} posible(s) duplicado(s) con NOMBRE distinto — no se fusionaron (revisar a mano)`)
    if (arr.length < 2) continue
    gruposConDup++
    // Canónico: el que tiene leadgenId (META_FORM); si varios/ninguno, el más antiguo.
    const canonico = arr.find((l) => l.leadgenId) ?? arr[0]
    const dups = arr.filter((l) => l.id !== canonico.id)
    const c = canonico as Record<string, unknown>
    const data: Record<string, unknown> = {}
    for (const d of dups) {
      const dd = d as Record<string, unknown>
      // Absorber la CITA REAL si el canónico no la tiene.
      if (!c.citaId && !data.citaId && d.citaId) {
        data.citaId = d.citaId; data.pacienteId = canonico.pacienteId ?? d.pacienteId; data.fechaAgenda = d.fechaAgenda
        data.agendaFuente = canonico.agendaFuente ?? d.agendaFuente; data.ultimaGestionAt = new Date()
        if (d.estado === 'AGENDADO' && canonico.estado !== 'CONVERTIDO') data.estado = 'AGENDADO'
      }
      // Completar identificadores/datos que al canónico le falten.
      for (const k of ['telefono', 'email', 'rut', 'apellido', 'pacienteId', 'motivo', 'tratamiento'] as const) {
        if (!c[k] && !(k in data) && dd[k]) data[k] = dd[k]
      }
      // Mover las notas del duplicado al canónico y borrar el duplicado.
      await db.leadNota.updateMany({ where: { leadId: d.id }, data: { leadId: canonico.id } }).catch(() => {})
      await db.lead.delete({ where: { id: d.id } }).catch(() => {})
      fusionados++
    }
    // Respuestas del formulario: el que queda conserva las de todos (en la misma pregunta gana
    // la más reciente) y completa plazo y piezas si no los tenía. Antes se borraban con el duplicado.
    const porIngreso = [...arr].sort((a, b) => (a.ultimoIngresoAt ?? a.createdAt).getTime() - (b.ultimoIngresoAt ?? b.createdAt).getTime())
    const extra = porIngreso.reduce<string | null>((acc, l) => fusionarCamposExtra(acc, l.camposExtra) ?? acc, null)
    if (extra && extra !== canonico.camposExtra) data.camposExtra = extra
    const derivadas = derivarRespuestasLead(extra ?? canonico.camposExtra)
    for (const k of ['piezasReemplazar', 'plazoTratamiento'] as const) {
      if (canonico[k]?.trim()) continue
      const v = [...porIngreso].reverse().find((l) => l.id !== canonico.id && l[k]?.trim())?.[k] ?? derivadas[k]
      if (v) data[k] = v
    }
    data.notas = { create: { tipo: 'SISTEMA', texto: `Fusionados ${dups.length} duplicado(s) por identidad (mismo teléfono/email). Se conservó este registro canónico.` } }
    await db.lead.update({ where: { id: canonico.id }, data }).catch(() => {})
    // Si el canónico quedó AGENDADO y es de Meta Form, dispara el Schedule CRM
    // (idempotente; NO repite el landing que ya se disparó en el duplicado).
    const estadoFinal = (data.estado as string) ?? canonico.estado
    if (estadoFinal === 'AGENDADO' && canonico.leadgenId) void dispararEtapaCrmMeta(db, canonico.id, 'Schedule')
    detalle.push(`${canonico.nombre}: absorbió ${dups.length} duplicado(s)`)
  }
  return { grupos: gruposConDup, fusionados, detalle }
}

// ── Config de Meta / captación (admin) ────────────────────────────────────────

// Devuelve la config y GENERA el crmToken si falta (para el link del formulario).
export async function obtenerConfigCrm(db: TenantClient) {
  const c = await db.configuracion.findUnique({
    where: { id: 'singleton' },
    select: { metaEnabled: true, metaPixelId: true, metaCapiToken: true, metaTestCode: true, metaTestCodeHasta: true,
      metaCrmEnabled: true, metaCrmDatasetId: true, metaCrmAccessToken: true,
      metaLeadAdsEnabled: true, metaPageId: true, metaPageAccessToken: true, metaLeadAdsUltimo: true,
      crmToken: true, crmDiasSinGestion: true },
  })
  let crmToken = c?.crmToken ?? null
  if (!crmToken) { crmToken = nuevoToken(); await db.configuracion.update({ where: { id: 'singleton' }, data: { crmToken } }) }
  const rawTok = c?.metaCapiToken ?? null
  // Token de CRM: encriptado en DB → nunca se devuelve en claro. Solo se expone si
  // existe y sus últimos 4 (descifrando en memoria) para que la UI dé feedback.
  const crmTok = decryptNullable(c?.metaCrmAccessToken ?? null)
  const pageTok = decryptNullable(c?.metaPageAccessToken ?? null)
  return {
    metaEnabled: Boolean(c?.metaEnabled), metaPixelId: c?.metaPixelId ?? null,
    hasCapiToken: Boolean(rawTok), capiTokenLen: rawTok ? rawTok.length : 0, capiTokenLast4: rawTok ? rawTok.slice(-4) : null,
    metaTestCode: c?.metaTestCode ?? null,
    // Estado del test_event_code para el aviso de la UI: si sigue activo y hasta cuándo.
    testCodeActivo: Boolean(testCodeVigente(c?.metaTestCode, c?.metaTestCodeHasta)),
    testCodeHasta: c?.metaTestCodeHasta ? c.metaTestCodeHasta.toISOString() : null,
    crmToken,
    metaCrmEnabled: Boolean(c?.metaCrmEnabled), metaCrmDatasetId: c?.metaCrmDatasetId ?? null,
    hasCrmToken: Boolean(crmTok), crmTokenLast4: crmTok ? crmTok.slice(-4) : null,
    metaLeadAdsEnabled: Boolean(c?.metaLeadAdsEnabled), metaPageId: c?.metaPageId ?? null,
    hasPageToken: Boolean(pageTok), pageTokenLast4: pageTok ? pageTok.slice(-4) : null,
    metaLeadAdsUltimo: c?.metaLeadAdsUltimo ?? null,
    diasSinGestion: clampDias(c?.crmDiasSinGestion ?? DIAS_SIN_GESTION_DEFAULT),
  }
}

// Valida el token de Meta guardado (Pixel + Conversions API) sin enviar eventos.
export async function probarMeta(db: TenantClient) {
  return probarConexionMeta(await getMetaConfig(db))
}

// Valida la integración de CRM (dataset + token) enviando un evento de prueba.
export async function probarMetaCrm(db: TenantClient) {
  return probarConexionCrmMeta(await getMetaCrmConfig(db))
}

export async function guardarConfigCrm(db: TenantClient, body: Record<string, unknown>, ctx?: { slug?: string }) {
  const data: Record<string, unknown> = {}
  if (body.metaEnabled !== undefined) data.metaEnabled = Boolean(body.metaEnabled)
  if (body.metaPixelId !== undefined) data.metaPixelId = body.metaPixelId ? String(body.metaPixelId).trim() : null
  if (typeof body.metaCapiToken === 'string' && body.metaCapiToken.trim()) data.metaCapiToken = body.metaCapiToken.trim()
  if (body.metaCapiToken === null || body.metaCapiToken === '') data.metaCapiToken = null
  // test_event_code: al setear un valor, se activa por una ventana corta y luego se
  // auto-desactiva (no queda activo por accidente arruinando la optimización). Al
  // vaciarlo, se apaga de inmediato.
  if (body.metaTestCode !== undefined) {
    const tc = body.metaTestCode ? String(body.metaTestCode).trim() : null
    data.metaTestCode = tc
    data.metaTestCodeHasta = tc ? new Date(Date.now() + TEST_CODE_TTL_MIN * 60_000) : null
  }
  // Integración de CRM (dataset + token propios de la clínica). El token se guarda
  // ENCRIPTADO; solo se reescribe si viene un valor no vacío (write-only en la UI).
  if (body.metaCrmEnabled !== undefined) data.metaCrmEnabled = Boolean(body.metaCrmEnabled)
  if (body.metaCrmDatasetId !== undefined) data.metaCrmDatasetId = body.metaCrmDatasetId ? String(body.metaCrmDatasetId).trim() : null
  if (typeof body.metaCrmAccessToken === 'string' && body.metaCrmAccessToken.trim()) data.metaCrmAccessToken = encryptNullable(body.metaCrmAccessToken.trim())
  if (body.metaCrmAccessToken === null || body.metaCrmAccessToken === '') data.metaCrmAccessToken = null
  // Recepción nativa de Lead Ads (webhook). Token de página encriptado (write-only).
  if (body.metaLeadAdsEnabled !== undefined) data.metaLeadAdsEnabled = Boolean(body.metaLeadAdsEnabled)
  if (body.metaPageId !== undefined) data.metaPageId = body.metaPageId ? String(body.metaPageId).trim() : null
  if (typeof body.metaPageAccessToken === 'string' && body.metaPageAccessToken.trim()) data.metaPageAccessToken = encryptNullable(body.metaPageAccessToken.trim())
  if (body.metaPageAccessToken === null || body.metaPageAccessToken === '') data.metaPageAccessToken = null
  if (body.diasSinGestion !== undefined) data.crmDiasSinGestion = clampDias(body.diasSinGestion)
  await db.configuracion.update({ where: { id: 'singleton' }, data })

  // Denormaliza el enrutamiento de Lead Ads al control-plane (como waNumero): el
  // webhook resuelve la clínica por page_id sin abrir cada base. Solo si cambió algo.
  if (ctx?.slug && (data.metaPageId !== undefined || data.metaLeadAdsEnabled !== undefined)) {
    const ctl: Record<string, unknown> = {}
    if (data.metaPageId !== undefined) ctl.metaPageId = data.metaPageId
    if (data.metaLeadAdsEnabled !== undefined) ctl.metaLeadAdsEnabled = data.metaLeadAdsEnabled
    // Si esta denormalización falla, el webhook rutea con datos VIEJOS (leads perdidos
    // o en otra clínica): el error debe verse, no tragarse.
    await control.clinica.update({ where: { slug: ctx.slug }, data: ctl }).catch((e) => {
      log.error('crm: no se pudo denormalizar metaPageId/metaLeadAdsEnabled al control-plane (el ruteo del webhook queda desactualizado)', { slug: ctx.slug, err: serializeError(e) })
      captureError(e instanceof Error ? e : new Error(String(e)), { route: 'guardarConfigCrm-denormalizar' })
    })
  }
  return obtenerConfigCrm(db)
}

// Config pública del formulario hospedado (branding + Pixel ID). Valida el token.
export async function obtenerFormPublico(db: TenantClient, token: string) {
  const c = await db.configuracion.findUnique({
    where: { id: 'singleton' },
    select: { crmToken: true, nombre: true, logoUrl: true, direccion: true, telefono: true, ciudad: true, metaEnabled: true, metaPixelId: true },
  })
  if (!c || !c.crmToken || c.crmToken !== token) return null
  return {
    clinica: { nombre: c.nombre, logoUrl: c.logoUrl, direccion: c.direccion, telefono: c.telefono, ciudad: c.ciudad },
    pixelId: c.metaEnabled ? c.metaPixelId : null,
  }
}

// Valida el crmToken de una clínica (para el intake público).
export async function tokenCrmValido(db: TenantClient, token: string): Promise<boolean> {
  const c = await db.configuracion.findUnique({ where: { id: 'singleton' }, select: { crmToken: true } })
  return Boolean(c?.crmToken && c.crmToken === token)
}
