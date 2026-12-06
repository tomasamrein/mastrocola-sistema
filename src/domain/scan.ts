/**
 * El lector de código de barras escribe como un teclado. Según la distribución del teclado de la PC,
 * el guion de "REP-0001" puede salir como otro símbolo, o el lector puede agregar los asteriscos de Code 39.
 * Esta función deja el texto escaneado en la forma que entiende el sistema.
 */
export function normalizeScan(raw: string): string {
  let s = raw.trim()
  if (s.startsWith('*') && s.endsWith('*') && s.length > 2) s = s.slice(1, -1).trim()
  const m = /^rep[\s\-_'´`‐‑–—−/\.]*0*(\d{1,})$/i.exec(s)
  if (m) return `REP-${m[1]!.padStart(4, '0')}`
  return s
}

/** ¿Parece un código completo (y no algo que se está escribiendo)? */
export function looksLikeCode(s: string): boolean {
  return /^REP-\d{4,}$/i.test(s) || /^\d{8,14}$/.test(s)
}
