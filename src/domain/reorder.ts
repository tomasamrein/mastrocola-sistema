export interface ReorderRow {
  product_id: string
  code: string | null
  name: string
  brand: string | null
  stock: number
  min_stock: number
  supplier_id: string | null
  supplier: string | null
  phone: string | null
  suggested: number
}

export interface SupplierOrder {
  supplierId: string | null
  supplier: string
  phone: string | null
  rows: ReorderRow[]
}

/** Agrupa el plan por proveedor (los sin proveedor van al final), conservando el orden recibido. */
export function groupBySupplier(rows: ReorderRow[]): SupplierOrder[] {
  const map = new Map<string, SupplierOrder>()
  for (const r of rows) {
    const key = r.supplier_id ?? '-'
    const g = map.get(key) ?? { supplierId: r.supplier_id, supplier: r.supplier ?? 'Sin proveedor', phone: r.phone, rows: [] }
    g.rows.push(r)
    map.set(key, g)
  }
  return [...map.values()].sort((a, b) => Number(a.supplierId === null) - Number(b.supplierId === null))
}

/** Texto del pedido para copiar o mandar. `qty` pisa la cantidad sugerida (por producto). */
export function orderText(supplier: string, rows: ReorderRow[], qty: Record<string, number> = {}): string {
  const lines = rows
    .map((r) => ({ r, n: qty[r.product_id] ?? r.suggested }))
    .filter((x) => x.n > 0)
    .map(({ r, n }) => `• ${n} × ${r.name}${r.brand ? ` (${r.brand})` : ''}${r.code ? ` [${r.code}]` : ''}`)
  return [`Hola ${supplier}, te paso el pedido:`, ...lines, 'Gracias.'].join('\n')
}

/** Teléfono argentino → solo dígitos con 54 9 adelante (formato de wa.me). null si no alcanza para armarlo. */
export function whatsappNumber(phone: string | null | undefined): string | null {
  let d = (phone ?? '').replace(/\D/g, '')
  if (d.startsWith('54')) d = d.slice(2)
  d = d.replace(/^9/, '').replace(/^0/, '')
  // 10 dígitos = característica + número; si venía con el "15" del celular, se saca.
  const m = d.match(/^(\d{2,4})15(\d{6,8})$/)
  if (m && (m[1]! + m[2]!).length === 10) d = m[1]! + m[2]!
  return d.length === 10 ? `549${d}` : null
}

export function whatsappUrl(phone: string | null | undefined, text: string): string | null {
  const n = whatsappNumber(phone)
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null
}
