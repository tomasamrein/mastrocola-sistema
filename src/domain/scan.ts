/**
 * El lector de código de barras escribe como un teclado. Según la distribución del teclado de la PC,
 * el guion de "CE-001" puede salir como otro símbolo, o el lector puede agregar los asteriscos de Code 39.
 * Esta función deja el texto escaneado en la forma que entiende el sistema.
 *
 * Los códigos propios son PREFIJO-NÚMERO (2 a 5 letras, ver el diccionario). Se corrige solo cuando hay un
 * símbolo en el medio: así "EF173" (código de un proveedor) o "A-1" (estantería) no se tocan.
 */
export function normalizeScan(raw: string): string {
  let s = raw.trim()
  if (s.startsWith('*') && s.endsWith('*') && s.length > 2) s = s.slice(1, -1).trim()
  const m = /^([a-z]{2,5})[\-_'´`‐‑–—−/.]+0*(\d+)$/i.exec(s)
  if (m) return `${m[1]!.toUpperCase()}-${m[2]!.padStart(3, '0')}`
  return s
}

/** ¿Parece un código completo (y no algo que se está escribiendo)? */
export function looksLikeCode(s: string): boolean {
  return /^[A-Z]{2,5}-\d{3,}$/i.test(s) || /^\d{8,14}$/.test(s)
}
