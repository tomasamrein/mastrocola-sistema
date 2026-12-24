import type { Cents } from '@/lib/money'

/** A partir de cuánto avisamos que el costo subió y conviene revisar el precio de venta (como el prototipo). */
export const COST_ALERT_PCT = 8

/** Suba del costo en % (entero). null si no hay costo anterior, no hay costo nuevo o no subió lo suficiente. */
export function costRise(prev: Cents, next: Cents | null): number | null {
  if (next === null || prev <= 0) return null
  const pct = ((next - prev) / prev) * 100
  return pct > COST_ALERT_PCT ? Math.round(pct) : null
}

/** Margen sobre el precio de venta con un costo dado, en % entero. null si no hay precio. */
export function marginWith(price: Cents, cost: Cents): number | null {
  if (price <= 0) return null
  return Math.round(((price - cost) / price) * 100)
}

/** Total de la compra en centavos: suma cantidad × costo de los renglones que tienen costo. */
export function purchaseTotal(lines: { qty: number; cost: Cents | null }[]): Cents {
  return lines.reduce((s, l) => s + (l.cost === null ? 0 : l.cost * l.qty), 0)
}
