import type { Request, Response } from 'express'
import { tenantDb } from '@/middlewares/tenant'
import * as crmSvc from '@/services/crm.service'
import * as clinica from '@/services/ext-clinica.service'
import * as ext from '@/services/ext.service'

// ── Acceso externo read-only (autenticado por API key → requireApiKey) ────────
export async function getExtLeads(req: Request, res: Response) {
  const { estado, origen, q, desde, hasta } = req.query as Record<string, string | undefined>
  res.json(await crmSvc.listarLeads(tenantDb(req), { estado, origen, q, desde, hasta }))
}
export async function getExtLead(req: Request, res: Response) {
  res.json(await crmSvc.obtenerLead(tenantDb(req), req.params.id))
}
export async function getExtResumen(req: Request, res: Response) {
  res.json(await crmSvc.resumenCrm(tenantDb(req)))
}
export async function getExtStats(req: Request, res: Response) {
  res.json(await ext.estadisticasPlataforma(tenantDb(req)))
}
export async function getExtIngresosPorCampana(req: Request, res: Response) {
  const { desde, hasta } = req.query as Record<string, string | undefined>
  res.json(await crmSvc.ingresosPorCampana(tenantDb(req), { desde, hasta }))
}
export async function getExtPagosPaciente(req: Request, res: Response) {
  res.json(await crmSvc.pagosDePaciente(tenantDb(req), req.params.pacienteId))
}
export async function getExtAsistenciaPorCampana(req: Request, res: Response) {
  const { desde, hasta } = req.query as Record<string, string | undefined>
  res.json(await crmSvc.asistenciaPorCampana(tenantDb(req), { desde, hasta }))
}
export async function getExtNoShows(req: Request, res: Response) {
  const { desde, hasta } = req.query as Record<string, string | undefined>
  res.json(await crmSvc.listarNoShowsRecaptura(tenantDb(req), { desde, hasta }))
}

export async function getExtAgenda(req: Request, res: Response) {
  const { desde, hasta, profesional, estado, incluir_canceladas } = req.query as Record<string, string | undefined>
  res.json(await clinica.verAgenda(tenantDb(req), { desde, hasta, profesional, estado, incluirCanceladas: incluir_canceladas === 'true' }))
}
export async function getExtHorasDisponibles(req: Request, res: Response) {
  const { desde, hasta, profesional, duracion_min } = req.query as Record<string, string | undefined>
  res.json(await clinica.horasDisponibles(tenantDb(req), { desde, hasta, profesional, duracionMin: Number(duracion_min) || undefined }))
}
export async function getExtPacientes(req: Request, res: Response) {
  res.json(await clinica.buscarPacientes(tenantDb(req), String(req.query.q ?? '')))
}
export async function getExtPaciente(req: Request, res: Response) {
  res.json(await clinica.verPaciente(tenantDb(req), req.params.id))
}

// ── Gestión de la API key (admin de la clínica → adminTenant, req.clinica del JWT) ──
export async function getApiKey(req: Request, res: Response) {
  res.json(await ext.estadoApiKey(req.clinica!.id))
}
export async function postRotarApiKey(req: Request, res: Response) {
  res.status(201).json(await ext.rotarApiKey(req.clinica!.id))
}
export async function deleteApiKey(req: Request, res: Response) {
  res.json(await ext.revocarApiKey(req.clinica!.id))
}
