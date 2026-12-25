// Llena plazoTratamiento y piezasReemplazar de los leads que entraron antes de que esas
// columnas se derivaran del formulario de Meta (lib/respuestas-lead.ts). Solo columnas VACÍAS.
//
// Escribe con SQL directo y no por crm.service A PROPÓSITO: no toca ultimaGestionAt, estado ni
// updatedAt, no crea notas y no dispara eventos a Meta. El informe no lleva datos personales:
// solo conteos, opciones del formulario y textos de preguntas.
import type { TenantClient } from '@/db/tenant'
import { derivarRespuestasLead, esPreguntaPiezas, esPreguntaPlazo, leerCamposExtra, plazoDeRespuesta } from '@/lib/respuestas-lead'

export interface InformeBackfillRespuestas {
  modo: 'SIMULACIÓN' | 'APLICADO'
  leadsTotales: number
  leadsConRespuestas: number
  conRespuestaDePlazo: number
  conRespuestaDePiezas: number
  llenaria: { plazoTratamiento: number; piezasReemplazar: number }
  porValor: { plazoTratamiento: Record<string, number>; piezasReemplazar: Record<string, number> }
  yaTenianDato: { plazoTratamiento: number; piezasReemplazar: number }
  noReconocidas: { respuestasDePlazo: Record<string, number>; preguntasSinColumna: Record<string, number> }
  escritos?: { plazoTratamiento: number; piezasReemplazar: number }
}

const vacio = (v: string | null) => !v || !v.trim()
const sumar = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1 }
// Una opción de Meta es snake_case sin espacios («lo_antes_posible»). Si no lo parece, puede ser
// texto que escribió la persona y no sale en el informe.
const opcionOTextoLibre = (r: string) => (/^[\p{L}\p{N}_¿?¡!.,-]{1,60}$/u.test(r) ? r : '(texto libre)')

export async function backfillRespuestasLead(db: TenantClient, opts: { apply: boolean }): Promise<InformeBackfillRespuestas> {
  const leadsTotales = await db.lead.count()
  const leads = await db.lead.findMany({
    where: { camposExtra: { not: null } },
    select: { id: true, camposExtra: true, plazoTratamiento: true, piezasReemplazar: true },
    orderBy: { createdAt: 'asc' },
  })
  const inf: InformeBackfillRespuestas = {
    modo: opts.apply ? 'APLICADO' : 'SIMULACIÓN',
    leadsTotales, leadsConRespuestas: 0, conRespuestaDePlazo: 0, conRespuestaDePiezas: 0,
    llenaria: { plazoTratamiento: 0, piezasReemplazar: 0 },
    porValor: { plazoTratamiento: {}, piezasReemplazar: {} },
    yaTenianDato: { plazoTratamiento: 0, piezasReemplazar: 0 },
    noReconocidas: { respuestasDePlazo: {}, preguntasSinColumna: {} },
    ...(opts.apply ? { escritos: { plazoTratamiento: 0, piezasReemplazar: 0 } } : {}),
  }

  for (const l of leads) {
    const respuestas = leerCamposExtra(l.camposExtra)
    if (!respuestas.length) continue
    inf.leadsConRespuestas++
    let tienePlazo = false, tienePiezas = false
    for (const [pregunta, respuesta] of respuestas) {
      if (esPreguntaPiezas(pregunta)) tienePiezas = true
      else if (esPreguntaPlazo(pregunta)) {
        tienePlazo = true
        if (!plazoDeRespuesta(respuesta)) sumar(inf.noReconocidas.respuestasDePlazo, opcionOTextoLibre(respuesta))
      } else sumar(inf.noReconocidas.preguntasSinColumna, pregunta)
    }
    if (tienePlazo) inf.conRespuestaDePlazo++
    if (tienePiezas) inf.conRespuestaDePiezas++

    const d = derivarRespuestasLead(l.camposExtra)
    if (d.plazoTratamiento) {
      if (!vacio(l.plazoTratamiento)) inf.yaTenianDato.plazoTratamiento++
      else {
        inf.llenaria.plazoTratamiento++
        sumar(inf.porValor.plazoTratamiento, d.plazoTratamiento)
        if (opts.apply && inf.escritos) {
          // La condición de vacío va también en el WHERE: si recepción lo llenó mientras corría, gana ella.
          inf.escritos.plazoTratamiento += await db.$executeRaw`UPDATE "Lead" SET "plazoTratamiento" = ${d.plazoTratamiento} WHERE "id" = ${l.id} AND ("plazoTratamiento" IS NULL OR TRIM("plazoTratamiento") = '')`
        }
      }
    }
    if (d.piezasReemplazar) {
      if (!vacio(l.piezasReemplazar)) inf.yaTenianDato.piezasReemplazar++
      else {
        inf.llenaria.piezasReemplazar++
        sumar(inf.porValor.piezasReemplazar, d.piezasReemplazar)
        if (opts.apply && inf.escritos) {
          inf.escritos.piezasReemplazar += await db.$executeRaw`UPDATE "Lead" SET "piezasReemplazar" = ${d.piezasReemplazar} WHERE "id" = ${l.id} AND ("piezasReemplazar" IS NULL OR TRIM("piezasReemplazar") = '')`
        }
      }
    }
  }
  return inf
}
