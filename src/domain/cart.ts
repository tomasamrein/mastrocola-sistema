import { applyDiscount, lineTotal, sumCents, type Cents } from '@/lib/money'

export interface CartLine {
  productId: string
  name: string
  code: string | null
  /** precio de lista en centavos (el servidor vuelve a tomarlo de la base al confirmar) */
  price: Cents
  /** costo en centavos, para la ganancia estimada */
  cost: Cents
  shelf: string | null
  qty: number
  stock: number
  minStock: number
}

export const DISCOUNTS = [0, 3, 5, 10] as const

/**
 * Suma 1 al producto si ya está en el carrito o lo agrega arriba. Puede pasarse del stock (sirve para presupuestar):
 * `over` avisa que con esa cantidad no se puede vender.
 */
export function addToCart(lines: CartLine[], line: Omit<CartLine, 'qty'>): { lines: CartLine[]; over: boolean } {
  const i = lines.findIndex((l) => l.productId === line.productId)
  if (i === -1) return { lines: [{ ...line, qty: 1 }, ...lines], over: line.stock < 1 }
  const cur = lines[i]!
  return { lines: lines.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l)), over: cur.qty + 1 > cur.stock }
}

export function cartTotals(lines: readonly CartLine[], discountPct: number): { subtotal: Cents; discount: Cents; total: Cents; units: number; profit: Cents } {
  const subtotal = sumCents(lines.map((l) => lineTotal(l.price, l.qty)))
  const { discount, total } = applyDiscount(subtotal, discountPct)
  const cost = sumCents(lines.map((l) => lineTotal(l.cost, l.qty)))
  return { subtotal, discount, total, units: lines.reduce((n, l) => n + l.qty, 0), profit: total - cost }
}

/** Productos que van a quedar por debajo de su mínimo (o sin stock) después de la venta. */
export const belowMinimum = (lines: readonly CartLine[]): CartLine[] => lines.filter((l) => l.minStock > 0 && l.stock - l.qty <= l.minStock)

/** Lo que impide confirmar: sin precio siempre; cantidad mayor al stock solo para vender (un presupuesto sí puede). */
export function cartProblems(lines: readonly CartLine[], forQuote = false): string[] {
  const out: string[] = []
  for (const l of lines) {
    if (l.price <= 0) out.push(`“${l.name}” no tiene precio cargado`)
    else if (!forQuote && l.qty > l.stock) out.push(l.stock > 0 ? `De “${l.name}” solo quedan ${l.stock}` : `“${l.name}” no tiene stock`)
  }
  return out
}
