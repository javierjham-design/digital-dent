// Respuestas del Formulario Instantáneo de Meta guardadas en `lead.camposExtra` (JSON
// pregunta→respuesta). Meta arma la key con el texto de la pregunta en snake_case
// («¿cuántas_piezas_necesitas_reemplazar?») y la respuesta con la key de la opción
// («2_a_3_piezas»): se devuelven legibles, en el orden del formulario. JSON vacío o roto → [].
export interface RespuestaFormulario { pregunta: string; respuesta: string }

const legible = (s: string) => s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
const mayuscula = (s: string) => s.replace(/^(¿?)(\p{L})/u, (_, signo: string, letra: string) => signo + letra.toUpperCase())

export function respuestasFormulario(json: string | null | undefined): RespuestaFormulario[] {
  if (!json) return []
  let obj: unknown
  try { obj = JSON.parse(json) } catch { return [] }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return []
  return Object.entries(obj as Record<string, unknown>)
    .filter(([, v]) => v != null && String(v).trim() !== '')
    .map(([k, v]) => ({ pregunta: mayuscula(legible(k)), respuesta: mayuscula(legible(String(v))) }))
}
