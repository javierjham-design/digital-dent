import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { TenantClient } from '@/db/tenant'
import { HERRAMIENTAS, MAX_LOTE, responderMcp } from '@/services/mcp.service'
import { ESTADOS_CITA } from '@/services/ext-clinica.service'

// Una base que revienta al primer acceso, con datos personales en el mensaje: así se ve
// si un error interno llega tal cual a Claude.
const dbQueRevienta = new Proxy({}, { get() { throw new Error('Juan Pérez 12.345.678-9') } }) as unknown as TenantClient
const db = {} as TenantClient

describe('conector de Claude por URL (JSON-RPC)', () => {
  it('initialize devuelve la versión que pide el cliente y anuncia solo tools', async () => {
    const r = await responderMcp(db, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }) as { result: Record<string, any> }
    expect(r.result.protocolVersion).toBe('2025-03-26')
    expect(Object.keys(r.result.capabilities)).toEqual(['tools'])
    expect(r.result.serverInfo.name).toBe('clariva')
  })

  it('una notificación no lleva respuesta (el controller contesta 202)', async () => {
    expect(await responderMcp(db, { jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull()
    expect(await responderMcp(db, [{ jsonrpc: '2.0', method: 'notifications/initialized' }])).toBeNull()
  })

  it('tools/list: todas de solo lectura y con esquema de objeto', async () => {
    const r = await responderMcp(db, { jsonrpc: '2.0', id: 2, method: 'tools/list' }) as { result: { tools: any[] } }
    expect(r.result.tools).toHaveLength(HERRAMIENTAS.length)
    for (const t of r.result.tools) {
      expect(t.annotations.readOnlyHint).toBe(true)
      expect(t.annotations.destructiveHint).toBe(false)
      expect(t.inputSchema.type).toBe('object')
    }
  })

  it('las mismas herramientas que el servidor local de mcp-server/', () => {
    const src = readFileSync(fileURLToPath(new URL('../../mcp-server/src/index.mjs', import.meta.url)), 'utf8')
    const locales = [...src.matchAll(/server\.tool\(\s*'([a-z_]+)'/g)].map((m) => m[1]).sort()
    expect(locales.length).toBeGreaterThan(0)
    expect(HERRAMIENTAS.map((h) => h.name).sort()).toEqual(locales)
  })

  it('el servidor local acepta los mismos estados de cita que la agenda', () => {
    // Un estado nuevo en CITA_ESTADOS que no llegue al enum local haría que Claude Desktop
    // rechace un filtro que el conector por URL sí acepta.
    const src = readFileSync(fileURLToPath(new URL('../../mcp-server/src/index.mjs', import.meta.url)), 'utf8')
    const m = src.match(/const ESTADOS_CITA = \[([^\]]+)\]/)
    expect(m).not.toBeNull()
    const locales = [...m![1].matchAll(/'([A-Z_]+)'/g)].map((x) => x[1])
    expect(locales).toEqual(ESTADOS_CITA)
  })

  it('un error interno no llega a Claude con sus datos; uno de negocio sí', async () => {
    const interno = await responderMcp(dbQueRevienta, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'resumen_crm', arguments: {} } }) as { result: any }
    expect(interno.result.isError).toBe(true)
    expect(interno.result.content[0].text).not.toContain('Pérez')
    expect(interno.result.content[0].text).toContain('Error interno')

    const sinId = await responderMcp(db, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'ver_lead', arguments: {} } }) as { result: any }
    expect(sinId.result.isError).toBe(true)
    expect(sinId.result.content[0].text).toBe('Error: Falta "id".')
  })

  it('herramienta o método desconocido → error JSON-RPC con el mismo id', async () => {
    const h = await responderMcp(db, { jsonrpc: '2.0', id: 'a', method: 'tools/call', params: { name: 'borrar_todo' } }) as { id: unknown; error: { code: number } }
    expect(h).toMatchObject({ id: 'a', error: { code: -32602 } })
    const m = await responderMcp(db, { jsonrpc: '2.0', id: 'b', method: 'resources/list' }) as { error: { code: number } }
    expect(m.error.code).toBe(-32601)
  })

  it('un lote se responde entero, pero con tope', async () => {
    const dos = await responderMcp(db, [{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', id: 2, method: 'ping' }])
    expect(dos).toEqual([{ jsonrpc: '2.0', id: 1, result: {} }, { jsonrpc: '2.0', id: 2, result: {} }])
    const muchos = Array.from({ length: MAX_LOTE + 1 }, (_, i) => ({ jsonrpc: '2.0', id: i, method: 'ping' }))
    const r = await responderMcp(db, muchos) as { error: { code: number } }
    expect(r.error.code).toBe(-32600)
  })

  it('un cuerpo que no es JSON-RPC → Invalid Request', async () => {
    const r = await responderMcp(db, 'hola') as { id: unknown; error: { code: number } }
    expect(r).toMatchObject({ id: null, error: { code: -32600 } })
  })
})
