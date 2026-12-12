// Direcciones del conector de Claude. La API vive en el backend (api.clariva.cl), NO en el
// subdominio del panel (<slug>.clariva.cl): con una base relativa (/api/v1, en desarrollo)
// se antepone el origin; nunca el origin a secas, que apuntaría al SPA.
export function baseApiAbsoluta(apiBase: string, origin: string): string {
  const base = apiBase.replace(/\/+$/, '')
  return base.startsWith('http') ? base : `${origin.replace(/\/+$/, '')}${base}`
}

// Lo que se pega en Claude → Conectores: ahí no se pueden poner cabeceras, así que la key
// va en la ruta.
export function enlaceConector(base: string, apiKey: string): string {
  return `${base}/mcp/${encodeURIComponent(apiKey)}`
}

// Claude Code sí acepta cabeceras: la key no queda escrita en ninguna URL.
export function comandoClaudeCode(base: string, apiKey: string): string {
  return `claude mcp add --transport http clariva ${base}/mcp --header "Authorization: Bearer ${apiKey}"`
}
