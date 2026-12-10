import { describe, it, expect } from 'vitest'
import { mapearFieldData } from '@/services/meta-leadads.service'
import { fusionarCamposExtra } from '@/services/crm.service'

// field_data tal como lo entrega Graph para los formularios reales de la clínica: las keys de
// las preguntas propias traen el texto de la pregunta con ¿…? y las respuestas son la KEY de la
// opción elegida. La pregunta "¿Para cuándo…?" se agregó editando el formulario de implantes.
const fd = (pares: [string, string][]) => pares.map(([name, v]) => ({ name, values: [v] }))
const IDENTIDAD: [string, string][] = [['full_name', 'Ana María Pérez'], ['phone_number', '+56911112222'], ['email', 'ana@mail.cl']]

describe('mapearFieldData: ninguna respuesta del formulario se pierde', () => {
  it('formulario de implantes EDITADO: las dos preguntas quedan con su texto y ninguna se disfraza de Motivo', () => {
    const m = mapearFieldData(fd([
      ['¿cuántas_piezas_necesitas_reemplazar?', '2_a_3_piezas'],
      ['¿para_cuándo_te_gustaría_realizarte_el_tratamiento?', 'lo_antes_posible'],
      ...IDENTIDAD,
    ]))
    expect(m.camposExtra).toEqual({
      '¿cuántas_piezas_necesitas_reemplazar?': '2_a_3_piezas',
      '¿para_cuándo_te_gustaría_realizarte_el_tratamiento?': 'lo_antes_posible',
    })
    expect(m.motivo).toBeUndefined()
    expect(m.noReconocidos).toEqual(['¿cuántas_piezas_necesitas_reemplazar?', '¿para_cuándo_te_gustaría_realizarte_el_tratamiento?'])
  })

  it('la identidad va a sus columnas y NO se repite en camposExtra', () => {
    const m = mapearFieldData(fd(IDENTIDAD))
    expect(m).toMatchObject({ nombre: 'Ana', apellido: 'María Pérez', telefono: '+56911112222', email: 'ana@mail.cl' })
    expect(m.camposExtra).toEqual({})
  })

  it('una pregunta sobre WhatsApp sigue siendo el teléfono (la regla de preguntas solo frena a Motivo)', () => {
    const m = mapearFieldData(fd([['¿cuál_es_tu_whatsapp?', '+56933334444'], ['full_name', 'Luis Soto']]))
    expect(m.telefono).toBe('+56933334444')
    expect(m.camposExtra).toEqual({})
  })

  it('un campo "motivo" (no pregunta) alimenta Motivo Y queda también en camposExtra', () => {
    const m = mapearFieldData(fd([['motivo_de_consulta', 'me duele una muela'], ...IDENTIDAD]))
    expect(m.motivo).toBe('me duele una muela')
    expect(m.camposExtra).toEqual({ motivo_de_consulta: 'me duele una muela' })
  })

  it('dos campos que caen en Motivo: el primero es el Motivo y el segundo YA NO se descarta', () => {
    const m = mapearFieldData(fd([['motivo', 'control'], ['comentario', 'prefiero la tarde'], ...IDENTIDAD]))
    expect(m.motivo).toBe('control')
    expect(m.camposExtra).toEqual({ motivo: 'control', comentario: 'prefiero la tarde' })
  })
})

describe('fusionarCamposExtra (reingreso de una persona que ya existía)', () => {
  it('suma la pregunta nueva a las respuestas que ya tenía', () => {
    const previo = JSON.stringify({ '¿cuántas_piezas_necesitas_reemplazar?': '1_pieza' })
    const nuevo = JSON.stringify({ '¿para_cuándo_te_gustaría_realizarte_el_tratamiento?': 'en_1-3_meses' })
    expect(JSON.parse(fusionarCamposExtra(previo, nuevo)!)).toEqual({
      '¿cuántas_piezas_necesitas_reemplazar?': '1_pieza',
      '¿para_cuándo_te_gustaría_realizarte_el_tratamiento?': 'en_1-3_meses',
    })
  })

  it('en la misma pregunta gana la respuesta más reciente', () => {
    const r = fusionarCamposExtra(JSON.stringify({ p: 'viejo', q: 'queda' }), JSON.stringify({ p: 'nuevo' }))
    expect(JSON.parse(r!)).toEqual({ p: 'nuevo', q: 'queda' })
  })

  it('sin respuestas nuevas no toca nada; previo vacío o roto se reemplaza por lo nuevo', () => {
    expect(fusionarCamposExtra(JSON.stringify({ p: 'x' }), undefined)).toBeUndefined()
    expect(fusionarCamposExtra(JSON.stringify({ p: 'x' }), '{}')).toBeUndefined()
    expect(JSON.parse(fusionarCamposExtra(null, JSON.stringify({ p: 'y' }))!)).toEqual({ p: 'y' })
    expect(JSON.parse(fusionarCamposExtra('no-json', JSON.stringify({ p: 'y' }))!)).toEqual({ p: 'y' })
  })
})
