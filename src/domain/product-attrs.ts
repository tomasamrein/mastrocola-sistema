/**
 * Atributos opcionales de repuestos con variantes (ej.: cojinetes de motor con sobremedida).
 * - medida: se guarda en milímetros; null = no aplica, 0 = estándar (STD).
 * - equivalencia: código de referencia al que equivale el producto (ver `product_equivalents` en la base).
 */

/** Sobremedidas habituales. Una medida fuera de esta lista se acepta, pero se avisa. */
export const COMMON_MEASURES: readonly number[] = [0, 0.25, 0.3, 0.5, 0.75, 0.8, 1]

export interface MeasureResult {
  /** milímetros (0 = STD) o null si la celda vino vacía */
  value: number | null
  error?: string
  warn?: string
}

/**
 * Lee una medida escrita de cualquier forma: `STD`, `0,25`, `0,25mm/010`, `0,25/010`, `1mm.`, `0.5 mm`, 0.75.
 * El sufijo `/010` es un código del fabricante, no la medida, y se descarta.
 */
export function parseMeasure(cell: string | number | null | undefined): MeasureResult {
  if (cell === null || cell === undefined) return { value: null }
  let n: number
  if (typeof cell === 'number') {
    n = cell
  } else {
    const s = cell.trim().toLowerCase()
    if (s === '') return { value: null }
    if (/^(std|estandar|estándar|standard)\b/.test(s)) return { value: 0 }
    const head = (s.split('/')[0] ?? '').replace(/mm/g, '').replace(/\s+/g, '').replace(/\.$/, '').replace(',', '.')
    n = /^\d+(\.\d+)?$/.test(head) ? Number(head) : NaN
  }
  if (!Number.isFinite(n) || n < 0 || n >= 10) return { value: null, error: `Medida inválida: "${String(cell).trim()}"` }
  const value = Math.round(n * 100) / 100
  if (!COMMON_MEASURES.includes(value)) return { value, warn: `Medida poco común: ${formatMeasure(value)}` }
  return { value }
}

/** `null` → '' · `0` → 'STD' · `0.25` → '0,25 mm' */
export function formatMeasure(mm: number | null | undefined): string {
  if (mm === null || mm === undefined) return ''
  if (mm === 0) return 'STD'
  return `${mm.toFixed(2).replace('.', ',')} mm`
}

/** Mismo criterio que `product_equiv_key` en la base: minúsculas y sin el sufijo `/5` (`20-371/5` ≡ `20-371`). */
export function equivKey(code: string | null | undefined): string | null {
  const s = (code ?? '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/\/\d+$/, '')
  return s === '' ? null : s
}

const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()

/** Texto libre prolijo: espacios colapsados. Vacío = null. */
export function cleanText(s: string | null | undefined): string | null {
  return squash(s) || null
}

/** Tipo en minúsculas ("biela"): se usa para agrupar equivalentes y filtrar. */
export function cleanType(s: string | null | undefined): string | null {
  return squash(s).toLowerCase() || null
}

/**
 * Nombre automático cuando la planilla no trae columna de nombre:
 * `10-873 · Cojinete de biela · Renault 1.6 K4M · STD`. El código y la medida lo hacen único.
 */
export function composeName(p: { ref: string | null; type: string | null; vehicle: string | null; measure: number | null; prefix?: string }): string {
  const prefix = squash(p.prefix)
  const type = p.type ? (prefix ? `${prefix} ${p.type}` : p.type.charAt(0).toUpperCase() + p.type.slice(1)) : prefix
  return [p.ref, type, p.vehicle, formatMeasure(p.measure)].map(squash).filter(Boolean).join(' · ')
}
