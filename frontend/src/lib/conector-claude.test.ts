import { describe, it, expect } from 'vitest'
import { baseApiAbsoluta, comandoClaudeCode, enlaceConector } from './conector-claude'

describe('conector de Claude', () => {
  it('usa la API del backend, no el subdominio del panel', () => {
    expect(baseApiAbsoluta('https://api.clariva.cl/api/v1/', 'https://digital-dent.clariva.cl')).toBe('https://api.clariva.cl/api/v1')
    expect(baseApiAbsoluta('/api/v1', 'http://localhost:5173/')).toBe('http://localhost:5173/api/v1')
  })

  it('el enlace para Claude lleva la key en la ruta; el comando de Claude Code, en la cabecera', () => {
    const base = 'https://api.clariva.cl/api/v1'
    expect(enlaceConector(base, 'clv_abc-123_X')).toBe('https://api.clariva.cl/api/v1/mcp/clv_abc-123_X')
    const cmd = comandoClaudeCode(base, 'clv_abc')
    expect(cmd).toContain(`${base}/mcp `)
    expect(cmd).toContain('"Authorization: Bearer clv_abc"')
    expect(cmd).not.toContain('/mcp/clv_abc')
  })
})
