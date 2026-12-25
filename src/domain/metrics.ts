/** Cálculos de presentación de Métricas (lo pesado se hace en la base con `metrics`). */

export type Period = 1 | 7 | 30
export const PERIODS: { days: Period; label: string }[] = [{ days: 1, label: 'Hoy' }, { days: 7, label: '7 días' }, { days: 30, label: '30 días' }]
export const compareLabel = (days: Period) => (days === 1 ? 'ayer' : `los ${days} días anteriores`)

/** Tope "redondo" del eje del gráfico (1, 1,5, 2, 3, 4, 5, 6, 8 o 10 × potencia de 10). */
export function niceMax(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1))))
  const m = v / p
  return ([1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((x) => m <= x) ?? 10) * p
}

/** Variación contra el período anterior. null si no hay con qué comparar o si es menor a medio punto. */
export function delta(cur: number, prev: number): { up: boolean; pct: number } | null {
  if (!prev) return null
  const d = ((cur - prev) / Math.abs(prev)) * 100
  if (Math.abs(d) < 0.5) return null
  return { up: d > 0, pct: Math.round(Math.abs(d)) }
}

/** Pesos abreviados para ejes y rankings: "15 mil", "1,25 M". */
export function shortMoney(pesos: number): string {
  const nb = ' '
  if (Math.abs(pesos) >= 1e6) return `${Number((pesos / 1e6).toFixed(2)).toString().replace('.', ',')}${nb}M`
  if (Math.abs(pesos) >= 1000) return `${Math.round(pesos / 1000)}${nb}mil`
  return `${Math.round(pesos)}`
}

export type RankKey = 'units' | 'profit' | 'rev'
export interface RankRow { product_id: string; name: string; units: number; rev: number; profit: number }

/** Los primeros `n` por la medida elegida (empates: más importe primero). */
export function rankBy(rows: RankRow[], key: RankKey, n = 8): RankRow[] {
  return [...rows].sort((a, b) => b[key] - a[key] || b.rev - a.rev).slice(0, n)
}
