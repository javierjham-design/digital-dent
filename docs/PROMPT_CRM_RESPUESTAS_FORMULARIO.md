# Prompt de desarrollo · Respuestas del Formulario de Meta como columnas del CRM

> Revisado contra `arch/split-frontend-backend` en el commit `7a81fd5` (12-dic-2026).
> Copiar desde aquí hacia abajo.

---

Lee `CLAUDE.md` y `docs/SESSION_HANDOFF.md` antes de empezar. Trabaja en una rama nueva desde
`arch/split-frontend-backend` y abre un PR.

## Objetivo

Que recepción vea en el listado del CRM, sin abrir cada ficha, **para cuándo** quiere el
tratamiento cada lead y **cuántas piezas** necesita, y que pueda filtrar por plazo para llamar
primero a los "Lo antes posible".

## Cómo está hoy

- La captura funciona. `mapearFieldData()` (`backend/src/services/meta-leadads.service.ts`) deja
  cada pregunta propia en `Lead.camposExtra`, y la ficha las muestra con `respuestasFormulario()`
  (`frontend/src/lib/formulario-meta.ts`). **No cambies esa captura ni ese bloque de la ficha.**
- `Lead.piezasReemplazar` existe, pero el formulario de Meta nunca la llena.
- No hay columna para el plazo. `tiempoDesdePerdida` es otro dato (hace cuánto perdió la pieza):
  **no la reutilices**.
- El listado, sus filtros y el botón "↓ Excel" (`frontend/src/pages/Crm.tsx`) no muestran ninguna
  de las dos respuestas.

## Datos reales del formulario de implantes (form_id 1186112917718146)

Muestra de 86 leads, del 18 al 23-dic-2026:

| Pregunta (key literal en `camposExtra`) | Respuestas recibidas |
|---|---|
| `¿cuándo_te_gustaría_realizar_el_tratamiento?` | `lo_antes_posible` · `dentro_de_1_o_2_meses` · `solo_estoy_consultando` |
| `¿cuántas_piezas_necesitas_reemplazar?` | `1_pieza` · `2_a_3_piezas` · `4_o_más_piezas` · `toda_la_arcada` · `no_estoy_seguro` |

La redacción puede cambiar cuando se duplique el formulario. Los tests actuales ya usan otra
variante: `¿para_cuándo_te_gustaría_realizarte_el_tratamiento?`.

## Qué construir

### 1. Schema (cambio aditivo)

Agrega a `Lead` en `backend/prisma/tenant/schema.prisma`:

    plazoTratamiento String? // INMEDIATO | PROXIMOS_MESES | CONSULTANDO (del formulario de Meta)

Corre `npm run tenant:initsql` y commitea el `init.sql` regenerado. No toques `migrate-tenants.ts`.

### 2. Derivar las columnas desde `camposExtra`

Crea una función pura, por ejemplo `derivarRespuestasLead(camposExtra)`, que devuelva
`{ plazoTratamiento?, piezasReemplazar? }`:

- Reconoce la pregunta por su texto normalizado (sin tildes, `¿?` ni guiones bajos), no por la key
  exacta ni por el `form_id`. Plazo: contiene "cuando" junto con "tratamiento" o "realizar".
  Piezas: contiene "cuantas piezas".
- Plazo: `lo_antes_posible` → `INMEDIATO`; opciones en meses → `PROXIMOS_MESES`; "consultando" o
  "cotizando" → `CONSULTANDO`.
- Piezas: guarda el texto legible ("2 a 3 piezas", "4 o más piezas", "Toda la arcada").
- Si no reconoce la pregunta o la respuesta, devuelve `undefined`. No inventes un valor: el dato
  crudo sigue en `camposExtra`.

Aplícala dentro de `ingestarLeadMetaInterno()` (`crm.service.ts`), no solo en el webhook: por ahí
pasan también el reproceso manual y el intake de Make.

- **Lead nuevo:** guarda ambas columnas (agrega el campo a `CrearLeadInput` y a `crearLead()`).
- **Reingreso:** el plazo se actualiza con la respuesta más reciente. `piezasReemplazar` se puede
  editar a mano, así que reemplázala solo si está vacía o si coincide con lo que se derivaba del
  `camposExtra` anterior. Nunca pises lo que escribió recepción.

### 3. Fusión de duplicados

`fusionarLeadsDuplicados()` borra el duplicado sin rescatar `camposExtra`, `piezasReemplazar` ni el
plazo, así que hoy esas respuestas se pierden. Haz que el registro que queda las conserve: usa
`fusionarCamposExtra()` dando prioridad a las más recientes y completa las columnas vacías.

### 4. API

- `GET /crm/leads` acepta `plazo` (uno de los tres valores; ignora cualquier otro) y lo aplica en
  el `where` de `listarLeads()`. Tiene que filtrar en el servidor: el listado corta en 500 leads y
  un filtro solo en pantalla dejaría gente fuera sin avisar.
- `PATCH /crm/leads/:id` permite editar `plazoTratamiento` y valida los tres valores o `null`.

### 5. Pantalla CRM (`frontend/src/pages/Crm.tsx`)

- **Listado:** una etiqueta de plazo por lead ("Lo antes posible" destacada, "1 a 2 meses" media,
  "Solo consultando" gris) y otra con las piezas. Sin dato, no se muestra nada. Revisa que en
  celular la fila no se desborde.
- **Filtro:** un selector "Plazo" junto al de estado, combinable con los demás filtros.
- **Ficha:** selector de plazo editable en "Datos de seguimiento". Mantén "Respuestas del formulario".
- **Excel:** columnas "Plazo" y "Piezas a reemplazar".

Las clínicas médicas y estéticas usan este mismo CRM: muestra el selector solo si hay leads con
plazo en el rango cargado, o si el filtro está activo.

### 6. Leads que ya entraron

Script `backend/src/scripts/backfill-respuestas-lead.ts`:

- Simulación por defecto; escribe solo con `--apply`, y recibe el slug de la clínica.
- Llena únicamente columnas vacías, a partir de `camposExtra`.
- No modifica `ultimaGestionAt` ni `estado`, no crea notas y no envía eventos a Meta.
- Informa cuántos leads revisó, cuántos llenaría por columna y qué respuestas no reconoció, sin
  datos personales.

No lo ejecutes con `--apply` en producción: entrega el resultado de la simulación y espera el OK de
Javier. Antes de aplicarlo, corre un backup fresco.

## Lo que no debe cambiar

- El webhook, la deduplicación por `leadgenId` y las reglas de reingreso.
- Los eventos a Meta (`lead`, `Schedule` y los demás): de ellos depende la optimización de las campañas.

## Pruebas

- Unitarias de la función: las respuestas de la tabla, las dos redacciones de la pregunta de plazo,
  una respuesta desconocida, y JSON vacío o roto.
- Integración: lead nuevo; reingreso que cambia el plazo; reingreso que respeta piezas editadas a
  mano; fusión que conserva las respuestas; filtro `plazo` combinado con estado.
- Un lead de prótesis (pregunta "¿qué es lo que más te molesta hoy?") queda con ambas columnas
  vacías y su respuesta intacta en `camposExtra`.
- Typecheck, lint, unit, integración y contrato en verde. Prueba la pantalla en una clínica demo,
  nunca escribiendo en `digital-dent`.

## Entrega

1. PR con capturas del listado en escritorio y celular.
2. Orden de despliegue: `migrate:tenants -- --strict` tiene que haber agregado la columna en todas
   las clínicas antes de que el código nuevo la lea. Confirma cómo queda cubierto en Railway.
3. Resultado de la simulación del script.
4. `docs/AI_CHANGELOG.md` y `docs/SESSION_HANDOFF.md` actualizados.
