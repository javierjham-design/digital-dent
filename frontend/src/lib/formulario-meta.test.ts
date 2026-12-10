import { describe, it, expect } from 'vitest'
import { respuestasFormulario } from './formulario-meta'

describe('respuestasFormulario', () => {
  it('vuelve legibles la pregunta y la opción elegida, en el orden del formulario', () => {
    const json = JSON.stringify({
      '¿cuántas_piezas_necesitas_reemplazar?': '2_a_3_piezas',
      '¿para_cuándo_te_gustaría_realizarte_el_tratamiento?': 'lo_antes_posible',
      '¿qué_es_lo_que_más_te_molesta_hoy?': 'los_ganchos_metálicos_(se_ven_o_me_lastiman)',
    })
    expect(respuestasFormulario(json)).toEqual([
      { pregunta: '¿Cuántas piezas necesitas reemplazar?', respuesta: '2 a 3 piezas' },
      { pregunta: '¿Para cuándo te gustaría realizarte el tratamiento?', respuesta: 'Lo antes posible' },
      { pregunta: '¿Qué es lo que más te molesta hoy?', respuesta: 'Los ganchos metálicos (se ven o me lastiman)' },
    ])
  })

  it('una key sin ¿? también se capitaliza', () => {
    expect(respuestasFormulario(JSON.stringify({ motivo_de_consulta: 'control' }))).toEqual([{ pregunta: 'Motivo de consulta', respuesta: 'Control' }])
  })

  it('sin datos, vacío, roto o con respuestas en blanco → nada que mostrar', () => {
    expect(respuestasFormulario(null)).toEqual([])
    expect(respuestasFormulario('')).toEqual([])
    expect(respuestasFormulario('{}')).toEqual([])
    expect(respuestasFormulario('no-json')).toEqual([])
    expect(respuestasFormulario('[1,2]')).toEqual([])
    expect(respuestasFormulario(JSON.stringify({ p: '  ' }))).toEqual([])
  })
})
