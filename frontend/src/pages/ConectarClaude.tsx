import { useEffect, useState } from 'react'
import { crmService } from '@/services/crm.service'
import { ApiError } from '@/services/api'
import { baseApiAbsoluta, comandoClaudeCode, enlaceConector } from '@/lib/conector-claude'

// Conectar Cláriva a la cuenta de Claude del usuario. Antes la key vivía al fondo del modal
// de configuración del CRM y solo servía con el servidor local (Node + carpeta mcp-server);
// ahora basta pegar un enlace en Claude → Conectores. La key es la misma de siempre: se
// guarda hasheada y se muestra UNA vez, así que el enlace solo se ve al generarlo.
const QUE_PUEDE = [
  'La agenda de cualquier día o semana (citas, estado, profesional y paciente) y las horas libres de cada profesional.',
  'Buscar pacientes por nombre, RUT o teléfono y ver sus datos de contacto, citas, planes de tratamiento, saldo y pagos. La ficha clínica (alergias, antecedentes, evoluciones) no se comparte, y cada consulta queda en el historial del paciente.',
  'Buscar leads por estado, origen, campaña o fecha, y ver el detalle de cada uno con las respuestas del formulario.',
  'El embudo del CRM y las estadísticas de la clínica (pacientes, citas de hoy y de la semana).',
  'Cuánto se cobró de verdad por cada campaña de Meta, y los pagos de un paciente.',
  'Asistencia y no-shows por campaña, y la lista de no-shows para recaptura.',
]

export function ConectarClaude() {
  const [activa, setActiva] = useState<boolean | null>(null)
  const [key, setKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [aviso, setAviso] = useState<{ t: string; ok: boolean } | null>(null)
  const notify = (t: string, ok = true) => { setAviso({ t, ok }); setTimeout(() => setAviso(null), 3500) }

  useEffect(() => {
    crmService.apiKeyEstado().then((r) => setActiva(r.hasApiKey)).catch((e) => notify(e instanceof ApiError ? e.message : 'No se pudo leer el estado', false))
  }, [])

  const base = baseApiAbsoluta(import.meta.env.VITE_API_URL ?? '/api/v1', window.location.origin)
  const enlace = key ? enlaceConector(base, key) : ''

  async function generar() {
    if (activa && !confirm('Ya hay un enlace activo. Al generar uno nuevo, el anterior deja de funcionar de inmediato: donde lo hayas pegado (Claude, Claude Code u otra integración) tendrás que poner el nuevo. ¿Continuar?')) return
    setBusy(true)
    try { const r = await crmService.rotarApiKey(); setKey(r.apiKey); setActiva(true) } catch (e) { notify(e instanceof ApiError ? e.message : 'No se pudo generar el enlace', false) } finally { setBusy(false) }
  }
  async function desconectar() {
    if (!confirm('Claude dejará de poder consultar los datos de la clínica. ¿Desconectar?')) return
    setBusy(true)
    try { await crmService.revocarApiKey(); setActiva(false); setKey(null); notify('Enlace revocado: Claude ya no tiene acceso') } catch (e) { notify(e instanceof ApiError ? e.message : 'No se pudo revocar', false) } finally { setBusy(false) }
  }
  const copiar = (t: string, que: string) => { navigator.clipboard.writeText(t).then(() => notify(`${que} copiado`)).catch(() => notify('No se pudo copiar; selecciónalo y cópialo a mano', false)) }

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold text-slate-900 mb-1">Conectar con Claude</h1>
      <p className="text-sm text-slate-500 mb-4">
        Conecta Cláriva a tu cuenta de Claude y pregúntale por tus leads, campañas, asistencia y pagos en lenguaje natural.
        Claude solo puede <span className="font-medium text-slate-700">leer</span>: no crea ni modifica nada, y solo ve los datos de esta clínica.
      </p>

      {aviso && <div className={`mb-4 text-sm px-3 py-2 rounded-lg ${aviso.ok ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>{aviso.t}</div>}

      <section className="bg-white border border-slate-200 rounded-2xl p-4 mb-4">
        {activa !== null && !key && (
          <p className={`text-sm mb-3 ${activa ? 'text-emerald-700' : 'text-slate-500'}`}>
            {activa
              ? '✓ Hay un enlace activo. Si ya lo pegaste en Claude, no tienes que hacer nada. Si lo perdiste, genera uno nuevo: por seguridad no se puede volver a mostrar.'
              : 'Aún no hay un enlace de conexión.'}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={generar} disabled={busy || activa === null}
            className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 text-white text-sm font-semibold rounded-xl">
            {busy ? 'Un momento…' : activa ? 'Generar un enlace nuevo' : 'Generar enlace de conexión'}
          </button>
          {activa && (
            <button type="button" onClick={desconectar} disabled={busy}
              className="px-4 py-2 border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-rose-600 text-sm font-semibold rounded-xl">Desconectar</button>
          )}
        </div>

        {key && (
          <div className="mt-4 space-y-4">
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800">
              <span className="font-semibold">Cópialo ahora: no se vuelve a mostrar.</span> Quien tenga este enlace puede leer los datos de tus pacientes y leads. No lo compartas ni lo pegues en un chat.
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1">Tu enlace de conexión</p>
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <span className="text-xs font-mono text-slate-700 break-all flex-1">{enlace}</span>
                <button type="button" onClick={() => copiar(enlace, 'Enlace')} className="shrink-0 px-3 py-1.5 bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold rounded-lg">Copiar enlace</button>
              </div>
            </div>

            <div>
              <p className="text-sm font-semibold text-slate-800 mb-1">Cómo agregarlo en Claude</p>
              <ol className="list-decimal pl-5 text-sm text-slate-600 space-y-1">
                <li>En Claude (web o app de escritorio), abre <span className="font-medium">Configuración → Conectores</span>.</li>
                <li>Toca <span className="font-medium">Agregar conector personalizado</span>.</li>
                <li>Nombre: <span className="font-medium">Cláriva</span>. URL: pega el enlace. Toca <span className="font-medium">Agregar</span>.</li>
                <li>En una conversación nueva, activa Cláriva en el menú de herramientas y pregúntale, por ejemplo: <i>«¿Qué pacientes tengo mañana y qué horas quedan libres?»</i></li>
              </ol>
              <p className="text-[11px] text-slate-400 mt-2">Si tu Claude es de un plan de equipo, quien administra la organización es quien agrega el conector.</p>
            </div>

            <details className="text-sm">
              <summary className="cursor-pointer text-slate-500">¿Usas Claude Code?</summary>
              <p className="text-xs text-slate-500 mt-2 mb-1">Corre este comando en la terminal (la clave va en una cabecera, no en la dirección):</p>
              <div className="flex items-start gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <code className="text-[11px] font-mono text-slate-700 break-all flex-1">{comandoClaudeCode(base, key)}</code>
                <button type="button" onClick={() => copiar(comandoClaudeCode(base, key), 'Comando')} className="shrink-0 text-xs font-semibold text-cyan-700">Copiar</button>
              </div>
            </details>
          </div>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-2xl p-4">
        <p className="text-sm font-semibold text-slate-800 mb-2">Qué puede consultar Claude</p>
        <ul className="list-disc pl-5 text-sm text-slate-600 space-y-1">
          {QUE_PUEDE.map((t) => <li key={t}>{t}</li>)}
        </ul>
      </section>
    </div>
  )
}
