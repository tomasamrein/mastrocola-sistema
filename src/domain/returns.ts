import { applyDiscount, lineTotal, sumCents, type Cents } from '@/lib/money'

export interface ReturnableItem {
  saleItemId: number
  name: string
  /** precio unitario del remito, en centavos */
  price: Cents
  sold: number
  returned: number
}

/** Cuántas unidades todavía se pueden devolver de un renglón. */
export const returnableQty = (i: Pick<ReturnableItem, 'sold' | 'returned'>): number => Math.max(i.sold - i.returned, 0)

/** Limita lo que se quiere devolver a lo que queda por devolver (entero, sin negativos). */
export function clampReturn(i: ReturnableItem, wanted: number): number {
  const n = Math.round(Number.isFinite(wanted) ? wanted : 0)
  return Math.min(Math.max(n, 0), returnableQty(i))
}

/**
 * Importe a devolver, igual que el servidor: precio y descuento del remito, con el redondeo a peso entero sobre lo
 * acumulado (así devolver en partes suma exactamente el total de la venta).
 * `prevTotal` = lo ya devuelto en devoluciones anteriores de ese remito.
 */
export function refundTotal(items: readonly ReturnableItem[], picked: Readonly<Record<number, number>>, discountPct: number, prevTotal: Cents): Cents {
  const prevSub = sumCents(items.map((i) => lineTotal(i.price, i.returned)))
  const thisSub = sumCents(items.map((i) => lineTotal(i.price, clampReturn(i, picked[i.saleItemId] ?? 0))))
  if (thisSub === 0) return 0
  return applyDiscount(prevSub + thisSub, discountPct).total - prevTotal
}

export const pickedUnits = (items: readonly ReturnableItem[], picked: Readonly<Record<number, number>>): number =>
  items.reduce((n, i) => n + clampReturn(i, picked[i.saleItemId] ?? 0), 0)
