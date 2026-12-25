// Columnas del CRM que salen de las respuestas del Formulario Instantáneo de Meta
// (`Lead.camposExtra`, JSON pregunta→respuesta). La pregunta se reconoce por su TEXTO y no
// por la key exacta ni por el form_id: la redacción cambia cada vez que la clínica duplica o
// edita el formulario («¿cuándo_te_gustaría_realizar_el_tratamiento?» y
// «¿para_cuándo_te_gustaría_realizarte_el_tratamiento?» son la misma pregunta).
// Lo que no se reconoce queda undefined, nunca adivinado: el dato crudo sigue en camposExtra.
import type { PlazoTratamiento } from '@shared/constants/plazo-tratamiento'

export interface RespuestasLead { plazoTratamiento?: PlazoTratamiento; piezasReemplazar?: string }

// Minúsculas, sin tildes, sin ¿?¡! y con los guiones bajos de Meta como espacios.
export const normalizarTexto = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[¿?¡!_]+/g, ' ').replace(/\s+/g, ' ').trim()

export const esPreguntaPlazo = (pregunta: string) => {
  const p = normalizarTexto(pregunta)
  return /\bcuando\b/.test(p) && /tratamiento|realizar/.test(p)
}
export const esPreguntaPiezas = (pregunta: string) => normalizarTexto(pregunta).includes('cuantas piezas')

export function plazoDeRespuesta(respuesta: string): PlazoTratamiento | undefined {
  const r = normalizarTexto(respuesta)
  if (/consultando|cotizando/.test(r)) return 'CONSULTANDO'
  if (/antes posible|pronto posible|inmediat/.test(r)) return 'INMEDIATO'
  if (/\bmes(es)?\b/.test(r)) return 'PROXIMOS_MESES'
  return undefined
}

// «2_a_3_piezas» → «2 a 3 piezas», «toda_la_arcada» → «Toda la arcada».
export const piezasLegibles = (respuesta: string) => respuesta.replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/^\p{L}/u, (c) => c.toUpperCase())

// JSON vacío, roto o que no es un objeto → sin respuestas.
export function leerCamposExtra(json: string | null | undefined): [string, string][] {
  let obj: unknown
  try { obj = json ? JSON.parse(json) : null } catch { return [] }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return []
  return Object.entries(obj as Record<string, unknown>)
    .map(([k, v]): [string, string] => [k, v == null ? '' : String(v).trim()])
    .filter(([, v]) => v !== '')
}

// Si la misma pregunta aparece con dos redacciones (el contacto respondió el formulario viejo y
// el nuevo), gana la ÚLTIMA: fusionarCamposExtra agrega las preguntas nuevas al final.
export function derivarRespuestasLead(camposExtra: string | null | undefined): RespuestasLead {
  const out: RespuestasLead = {}
  for (const [pregunta, respuesta] of leerCamposExtra(camposExtra)) {
    if (esPreguntaPiezas(pregunta)) {
      out.piezasReemplazar = piezasLegibles(respuesta)
    } else if (esPreguntaPlazo(pregunta)) {
      const plazo = plazoDeRespuesta(respuesta)
      if (plazo) out.plazoTratamiento = plazo
    }
  }
  return out
}
