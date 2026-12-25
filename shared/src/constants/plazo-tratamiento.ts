// Para cuándo quiere el lead hacerse el tratamiento (`Lead.plazoTratamiento`). Sale de la
// respuesta del Formulario Instantáneo de Meta y recepción la puede corregir en la ficha.
// Fuente única: el backend valida contra esta lista y el CRM muestra estas etiquetas.
export const PLAZOS_TRATAMIENTO = ['INMEDIATO', 'PROXIMOS_MESES', 'CONSULTANDO'] as const
export type PlazoTratamiento = (typeof PLAZOS_TRATAMIENTO)[number]

export const PLAZO_LABELS: Record<PlazoTratamiento, string> = {
  INMEDIATO: 'Lo antes posible',
  PROXIMOS_MESES: '1 a 2 meses',
  CONSULTANDO: 'Solo consultando',
}

export const esPlazoTratamiento = (v: unknown): v is PlazoTratamiento =>
  typeof v === 'string' && (PLAZOS_TRATAMIENTO as readonly string[]).includes(v)
