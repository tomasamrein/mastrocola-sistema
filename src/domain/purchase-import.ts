import { parseMoney, type Cents } from '@/lib/money'
import { normHeader, type Cell } from './import-products'

/**
 * Planilla de compras del proveedor (factura o remito exportado a Excel): código, cantidad y costo unitario.
 * Las columnas se detectan por el título; se tolera que la planilla tenga filas de encabezado arriba.
 */
export interface PurchaseColumns { headerRow: number; code: number | null; ean: number | null; name: number | null; qty: number | null; cost: number | null; total: number | null }

function role(h: string): keyof Omit<PurchaseColumns, 'headerRow'> | null {
  if (!h) return null
  if (/\b(barra|barras|ean|gtin)\b/.test(h)) return 'ean'
  if (/\b(cant|cantidad|unidades|uds|u)\b/.test(h)) return 'qty'
  if (/\b(subtotal|total|importe total)\b/.test(h)) return 'total'
  if (/\b(costo|precio|unitario|p unit|punit|neto|valor)\b/.test(h)) return 'cost'
  if (/\b(codigo|cod|articulo|sku|ref|referencia)\b/.test(h)) return 'code'
  if (/\b(descripcion|detalle|producto|nombre)\b/.test(h)) return 'name'
  return null
}

/** Busca, en las primeras 15 filas, la que tiene títulos de código y cantidad. */
export function detectPurchaseColumns(rows: Cell[][]): PurchaseColumns | null {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const cols: PurchaseColumns = { headerRow: r, code: null, ean: null, name: null, qty: null, cost: null, total: null }
    rows[r]!.forEach((cell, i) => {
      const k = role(normHeader(cell))
      if (k && cols[k] === null) cols[k] = i
    })
    if ((cols.code !== null || cols.ean !== null) && cols.qty !== null) return cols
  }
  return null
}

export interface PurchaseRow {
  /** número de fila en la planilla (1 = primera) */
  line: number
  codes: string[]
  name: string | null
  qty: number
  /** costo unitario en centavos; si solo hay total, se divide por la cantidad */
  cost: Cents | null
  error: string | null
}

const text = (c: Cell) => (c === null || c === undefined ? '' : c instanceof Date ? '' : String(c).trim())
/** Excel guarda los códigos numéricos largos como número: 7791234567890 → "7791234567890" (sin ".0" ni notación científica). */
const codeText = (c: Cell) => (typeof c === 'number' && Number.isInteger(c) ? c.toFixed(0) : text(c))

export function buildPurchaseRows(rows: Cell[][], cols: PurchaseColumns): PurchaseRow[] {
  const out: PurchaseRow[] = []
  for (let r = cols.headerRow + 1; r < rows.length; r++) {
    const row = rows[r] ?? []
    const codes = [cols.ean, cols.code].filter((i): i is number => i !== null).map((i) => codeText(row[i])).filter(Boolean)
    const name = cols.name !== null ? text(row[cols.name]) || null : null
    const rawQty = cols.qty !== null ? row[cols.qty] : null
    const noQty = rawQty === null || rawQty === undefined || text(rawQty) === ''
    if (!codes.length && noQty) continue // fila vacía, de totales o de notas
    const qtyCents = parseMoney(typeof rawQty === 'number' ? rawQty : text(rawQty))
    const qty = qtyCents === null ? NaN : qtyCents / 100
    let cost = cols.cost !== null ? parseMoney(typeof row[cols.cost] === 'number' ? (row[cols.cost] as number) : text(row[cols.cost])) : null
    if (cost === null && cols.total !== null && Number.isInteger(qty) && qty > 0) {
      const total = parseMoney(typeof row[cols.total] === 'number' ? (row[cols.total] as number) : text(row[cols.total]))
      if (total !== null) cost = Math.round(total / qty)
    }
    let error: string | null = null
    if (!codes.length) error = 'Sin código'
    else if (!Number.isInteger(qty) || qty < 1) error = 'Cantidad inválida'
    else if (cost !== null && cost < 0) error = 'Costo negativo'
    out.push({ line: r + 1, codes, name, qty: Number.isFinite(qty) ? qty : 0, cost, error })
  }
  return out
}

export interface MatchHit { query: string; id: string }

export type Resolved =
  | { kind: 'ok'; row: PurchaseRow; productId: string }
  | { kind: 'missing'; row: PurchaseRow }
  | { kind: 'ambiguous'; row: PurchaseRow; count: number }
  | { kind: 'error'; row: PurchaseRow }

/** Cruza cada fila con los productos encontrados: primero por código de barras, después por código. */
export function resolvePurchase(rows: PurchaseRow[], hits: MatchHit[]): Resolved[] {
  const by = new Map<string, Set<string>>()
  for (const h of hits) {
    const k = h.query.toUpperCase()
    if (!by.has(k)) by.set(k, new Set())
    by.get(k)!.add(h.id)
  }
  return rows.map((row): Resolved => {
    if (row.error) return { kind: 'error', row }
    for (const c of row.codes) {
      const ids = by.get(c.toUpperCase())
      if (!ids) continue
      if (ids.size > 1) return { kind: 'ambiguous', row, count: ids.size }
      return { kind: 'ok', row, productId: [...ids][0]! }
    }
    return { kind: 'missing', row }
  })
}

/** Junta renglones del mismo producto: suma cantidades y se queda con el último costo informado. */
export function mergeByProduct(ok: { productId: string; qty: number; cost: Cents | null }[]) {
  const m = new Map<string, { productId: string; qty: number; cost: Cents | null }>()
  for (const r of ok) {
    const prev = m.get(r.productId)
    m.set(r.productId, prev ? { productId: r.productId, qty: prev.qty + r.qty, cost: r.cost ?? prev.cost } : { ...r })
  }
  return [...m.values()]
}
