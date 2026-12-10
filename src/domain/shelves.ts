import type { ShelfOverview } from '@/features/stock/api'

export type ShelfLevel = '' | 'low' | 'out'

/** Color del estante según el peor producto que tiene: sin stock > bajo el mínimo > en orden. */
export function shelfLevel(s: Pick<ShelfOverview, 'out_count' | 'low_count'>): ShelfLevel {
  return s.out_count > 0 ? 'out' : s.low_count > 0 ? 'low' : ''
}

/** Agrupa los estantes por pasillo (letra), en orden. Deja afuera la fila "sin ubicación". */
export function groupByAisle(rows: ShelfOverview[]): { aisle: string; shelves: ShelfOverview[] }[] {
  const map = new Map<string, ShelfOverview[]>()
  for (const r of rows) {
    if (r.code === null) continue
    const key = r.aisle ?? r.code[0] ?? '?'
    map.set(key, [...(map.get(key) ?? []), r])
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([aisle, shelves]) => ({ aisle, shelves }))
}

/** Cantidades contadas que difieren del stock actual (lo único que hay que ajustar). */
export function countDiffs(rows: { id: string; stock: number }[], counted: Record<string, string>): { product_id: string; new_qty: number }[] {
  const out: { product_id: string; new_qty: number }[] = []
  for (const r of rows) {
    const raw = counted[r.id]
    if (raw === undefined || raw.trim() === '') continue
    const n = Number(raw)
    if (!Number.isInteger(n) || n < 0) continue
    if (n !== r.stock) out.push({ product_id: r.id, new_qty: n })
  }
  return out
}
