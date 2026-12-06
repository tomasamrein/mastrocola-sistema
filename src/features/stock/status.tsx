import type { StatusKey } from './api'

export const STATUS_LABEL: Record<StatusKey, string> = { ok: 'En stock', low: 'Stock bajo', out: 'Sin stock', uncounted: 'Sin contar' }
const STATUS_CLASS: Record<StatusKey, string> = { ok: 'b-ok', low: 'b-low', out: 'b-out', uncounted: 'b-mute' }

export function StatusBadge({ status }: { status: StatusKey }) {
  return <span className={`badge ${STATUS_CLASS[status]}`}>{STATUS_LABEL[status]}</span>
}

/** Mismo criterio que la base: sin contar / sin stock / bajo / en stock. */
export function statusOf(p: { counted_at: string | null; stock: number; min_stock: number }): StatusKey {
  if (!p.counted_at) return 'uncounted'
  if (p.stock <= 0) return 'out'
  if (p.stock <= p.min_stock) return 'low'
  return 'ok'
}
