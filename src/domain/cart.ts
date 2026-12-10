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

/** Suma 1 al producto si ya está en el carrito (sin pasarse del stock) o lo agrega arriba. */
export function addToCart(lines: CartLine[], line: Omit<CartLine, 'qty'>): { lines: CartLine[]; capped: boolean } {
  const i = lines.findIndex((l) => l.productId === line.productId)
  if (i === -1) return { lines: [{ ...line, qty: 1 }, ...lines], capped: false }
  const cur = lines[i]!
  if (cur.qty >= cur.stock) return { lines, capped: true }
  return { lines: lines.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l)), capped: false }
}

export function cartTotals(lines: readonly CartLine[], discountPct: number): { subtotal: Cents; discount: Cents; total: Cents; units: number; profit: Cents } {
  const subtotal = sumCents(lines.map((l) => lineTotal(l.price, l.qty)))
  const { discount, total } = applyDiscount(subtotal, discountPct)
  const cost = sumCents(lines.map((l) => lineTotal(l.cost, l.qty)))
  return { subtotal, discount, total, units: lines.reduce((n, l) => n + l.qty, 0), profit: total - cost }
}

/** Productos que van a quedar por debajo de su mínimo (o sin stock) después de la venta. */
export const belowMinimum = (lines: readonly CartLine[]): CartLine[] => lines.filter((l) => l.minStock > 0 && l.stock - l.qty <= l.minStock)

/** Líneas que no se pueden vender: cantidad mayor al stock, o sin precio. */
export function cartProblems(lines: readonly CartLine[]): string[] {
  const out: string[] = []
  for (const l of lines) {
    if (l.price <= 0) out.push(`“${l.name}” no tiene precio cargado`)
    else if (l.qty > l.stock) out.push(`De “${l.name}” solo quedan ${l.stock}`)
  }
  return out
}
