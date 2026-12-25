import { describe, it, expect } from 'vitest'
import { derivarRespuestasLead } from '@/lib/respuestas-lead'

// Respuestas reales del formulario de implantes (form_id 1186112917718146, 86 leads del 18 al
// 23-dic-2026) y la otra redacción de la pregunta de plazo que ya usaba un formulario anterior.
const PLAZO = '¿cuándo_te_gustaría_realizar_el_tratamiento?'
const PLAZO_V2 = '¿para_cuándo_te_gustaría_realizarte_el_tratamiento?'
const PIEZAS = '¿cuántas_piezas_necesitas_reemplazar?'
const json = (o: Record<string, unknown>) => JSON.stringify(o)

describe('derivarRespuestasLead: plazo', () => {
  it.each([
    ['lo_antes_posible', 'INMEDIATO'],
    ['dentro_de_1_o_2_meses', 'PROXIMOS_MESES'],
    ['solo_estoy_consultando', 'CONSULTANDO'],
  ])('%s → %s', (respuesta, esperado) => {
    expect(derivarRespuestasLead(json({ [PLAZO]: respuesta })).plazoTratamiento).toBe(esperado)
  })

  it('reconoce las dos redacciones de la pregunta', () => {
    expect(derivarRespuestasLead(json({ [PLAZO_V2]: 'lo_antes_posible' })).plazoTratamiento).toBe('INMEDIATO')
    expect(derivarRespuestasLead(json({ [PLAZO]: 'lo_antes_posible' })).plazoTratamiento).toBe('INMEDIATO')
  })

  it('"cotizando" también es solo consultar', () => {
    expect(derivarRespuestasLead(json({ [PLAZO]: 'solo_estoy_cotizando' })).plazoTratamiento).toBe('CONSULTANDO')
  })

  it('una respuesta desconocida no inventa un plazo', () => {
    expect(derivarRespuestasLead(json({ [PLAZO]: 'en_las_próximas_semanas' }))).toEqual({})
  })

  it('una pregunta con "cuándo" que no habla del tratamiento no es el plazo', () => {
    expect(derivarRespuestasLead(json({ '¿cuándo_perdiste_la_pieza?': 'hace_2_meses' }))).toEqual({})
  })
})

describe('derivarRespuestasLead: piezas', () => {
  it.each([
    ['1_pieza', '1 pieza'],
    ['2_a_3_piezas', '2 a 3 piezas'],
    ['4_o_más_piezas', '4 o más piezas'],
    ['toda_la_arcada', 'Toda la arcada'],
    ['no_estoy_seguro', 'No estoy seguro'],
  ])('%s → «%s»', (respuesta, esperado) => {
    expect(derivarRespuestasLead(json({ [PIEZAS]: respuesta })).piezasReemplazar).toBe(esperado)
  })
})

describe('derivarRespuestasLead: casos borde', () => {
  it('formulario completo: las dos columnas a la vez', () => {
    expect(derivarRespuestasLead(json({ [PIEZAS]: '2_a_3_piezas', [PLAZO]: 'lo_antes_posible' })))
      .toEqual({ piezasReemplazar: '2 a 3 piezas', plazoTratamiento: 'INMEDIATO' })
  })

  it.each([null, undefined, '', '{', 'null', '[]', '"texto"', '{}'])('JSON vacío o roto (%s) → sin columnas', (raw) => {
    expect(derivarRespuestasLead(raw as string | null | undefined)).toEqual({})
  })

  it('respuesta vacía → sin columna', () => {
    expect(derivarRespuestasLead(json({ [PIEZAS]: '  ', [PLAZO]: '' }))).toEqual({})
  })

  it('formulario de prótesis: ninguna columna', () => {
    expect(derivarRespuestasLead(json({ '¿qué_es_lo_que_más_te_molesta_hoy?': 'se_me_mueve_la_prótesis' }))).toEqual({})
  })

  it('con las dos redacciones de la pregunta, gana la última agregada (la respuesta más reciente)', () => {
    expect(derivarRespuestasLead(json({ [PLAZO]: 'solo_estoy_consultando', [PLAZO_V2]: 'lo_antes_posible' })).plazoTratamiento).toBe('INMEDIATO')
  })
})
