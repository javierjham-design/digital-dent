import type { Request, Response } from 'express'
import { tenantDb } from '@/middlewares/tenant'
import { tooMany } from '@/lib/errors'
import { rateLimit } from '@/lib/rate-limit'
import { responderMcp } from '@/services/mcp.service'

// Conector de Claude por URL (autenticado por API key → requireApiKey).
export async function postMcp(req: Request, res: Response) {
  // Por clínica, no por IP: Claude llama desde los servidores de Anthropic.
  const rl = rateLimit(`mcp:${req.clinica!.id}`, { limit: 120, windowMs: 60_000 })
  if (!rl.ok) {
    res.setHeader('Retry-After', String(rl.retryAfterSec))
    throw tooMany('Demasiadas consultas desde Claude. Espera un momento.')
  }
  const out = await responderMcp(tenantDb(req), req.body)
  if (out === null) { res.status(202).end(); return }
  res.json(out)
}

// Sin flujo SSE: el protocolo permite responder 405 al GET y el cliente sigue por POST.
export function mcpSoloPost(_req: Request, res: Response) {
  res.setHeader('Allow', 'POST')
  res.status(405).json({ error: 'El conector de Claude solo acepta POST.' })
}
