// Llena plazoTratamiento y piezasReemplazar de los leads que ya estaban en el CRM, a partir de
// las respuestas del formulario de Meta guardadas en camposExtra. Solo columnas vacías; no toca
// estado ni ultimaGestionAt, no crea notas y no emite nada a Meta
// (services/backfill-respuestas-lead.service.ts).
//
// Simulación por defecto (no escribe). Uso, desde backend/:
//   npx tsx src/scripts/backfill-respuestas-lead.ts <slug>
//   npx tsx src/scripts/backfill-respuestas-lead.ts <slug> --apply
// Antes de --apply en producción: backup fresco (CLAUDE.md, regla 10).
import { control } from '@/db/control'
import { tenantClient, disposeTenant } from '@/db/tenant'
import { assertBaseActual, assertControlActual } from '@/lib/db-guard'
import { backfillRespuestasLead } from '@/services/backfill-respuestas-lead.service'

const APPLY = process.argv.includes('--apply')
const slug = process.argv.slice(2).find((a) => !a.startsWith('--'))

async function main() {
  if (!slug) throw new Error('Falta el slug de la clínica: npx tsx src/scripts/backfill-respuestas-lead.ts <slug> [--apply]')
  await assertControlActual(control)
  const clinica = await control.clinica.findUnique({ where: { slug }, select: { slug: true, dbName: true } })
  if (!clinica) throw new Error(`No existe la clínica "${slug}"`)
  const db = tenantClient(clinica.dbName)
  await assertBaseActual(db, clinica.dbName)
  const informe = await backfillRespuestasLead(db, { apply: APPLY })
  console.log(JSON.stringify({ clinica: clinica.slug, ...informe }, null, 2))
  await disposeTenant(clinica.dbName)
  await control.$disconnect()
}

main().catch((e) => { console.error(String(e?.message ?? e)); process.exit(1) })
