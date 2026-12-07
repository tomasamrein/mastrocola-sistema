import { supabase } from '@/lib/supabase'

export type StatusKey = 'ok' | 'low' | 'out' | 'uncounted'
export type StatusFilter = 'all' | 'uncounted' | 'out' | 'low' | 'alert' | 'ok' | 'archived'
export type SortKey = 'name' | 'code' | 'shelf' | 'stock' | 'price' | 'margin' | 'status'

export interface ProductRow {
  id: string
  code: string
  ean: string | null
  internal_ref: string | null
  name: string
  brand: string | null
  shelf: string | null
  min_stock: number
  cost: number
  price: number
  stock: number
  counted: boolean
  status: StatusKey
  active: boolean
  exact: boolean
  total_count: number
}

export interface StockFilters {
  q: string
  status: StatusFilter
  shelf: string
  sort: SortKey
  dir: 'asc' | 'desc'
}

export interface StockSummary {
  total: number
  uncounted: number
  out_count: number
  low_count: number
  ok_count: number
  units: number
  value_cost: number
  value_price: number
}

export interface Shelf { code: string; aisle: string; name: string; active: boolean }

export interface ProductFull {
  id: string
  code: string
  ean: string | null
  internal_ref: string | null
  name: string
  brand: string | null
  shelf: string | null
  min_stock: number
  cost: number
  price: number
  stock: number
  counted_at: string | null
  active: boolean
  part_type: string | null
  vehicle: string | null
  /** milímetros: 0 = STD, null = no aplica */
  measure_mm: number | null
  equiv_code: string | null
}

export interface Movement {
  id: number
  qty: number
  type: 'venta' | 'ingreso' | 'ajuste' | 'devolucion'
  reason: string | null
  created_at: string
}

export interface ProductInput {
  name: string
  brand: string
  shelf: string
  ean: string
  internal_ref: string
  min_stock: number
  cost: number
  price: number
  part_type: string
  vehicle: string
  /** '' = no aplica · '0' = STD · '0.25'… */
  measure_mm: string
  equiv_code: string
}

export interface Equivalent {
  id: string
  code: string
  name: string
  brand: string | null
  internal_ref: string | null
  shelf: string | null
  stock: number
  counted: boolean
  price: number
  measure_mm: number | null
}

export interface ImportResult {
  created: number
  updated: number
  unchanged: number
  without_price: number
  errors: { row: number; message: string }[]
}

export interface AdjustResult {
  changed: number
  unchanged: number
  items: { product_id: string; code: string; name: string; before: number; after: number; diff: number }[]
}

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

export async function searchProducts(f: StockFilters, offset: number, limit = 100): Promise<{ rows: ProductRow[]; total: number }> {
  const rows = unwrap(
    await supabase.rpc('search_products', {
      p_q: f.q,
      p_status: f.status,
      p_shelf: f.shelf || undefined,
      p_sort: f.sort,
      p_dir: f.dir,
      p_limit: limit,
      p_offset: offset,
    }),
  ) as ProductRow[]
  return { rows, total: rows[0]?.total_count ?? 0 }
}

export async function getSummary(): Promise<StockSummary> {
  const rows = unwrap(await supabase.rpc('stock_summary')) as StockSummary[]
  return rows[0] ?? { total: 0, uncounted: 0, out_count: 0, low_count: 0, ok_count: 0, units: 0, value_cost: 0, value_price: 0 }
}

export async function listShelves(): Promise<Shelf[]> {
  return unwrap(await supabase.from('shelves').select('code,aisle,name,active').eq('active', true).order('code')) as Shelf[]
}

export async function getProduct(id: string): Promise<ProductFull> {
  return unwrap(
    await supabase.from('products').select('id,code,ean,internal_ref,name,brand,shelf,min_stock,cost,price,stock,counted_at,active,part_type,vehicle,measure_mm,equiv_code').eq('id', id).single(),
  ) as ProductFull
}

/** Productos intercambiables: mismo código de referencia, misma medida y mismo tipo. */
export async function getEquivalents(productId: string): Promise<Equivalent[]> {
  return unwrap(await supabase.rpc('product_equivalents', { p_id: productId })) as Equivalent[]
}

export async function getMovements(productId: string): Promise<Movement[]> {
  return unwrap(
    await supabase.from('stock_movements').select('id,qty,type,reason,created_at').eq('product_id', productId).order('created_at', { ascending: false }).limit(30),
  ) as Movement[]
}

export async function saveProduct(id: string | null, d: ProductInput): Promise<ProductFull> {
  const data = {
    ...d,
    shelf: d.shelf || null, brand: d.brand || null, ean: d.ean || null, internal_ref: d.internal_ref || null,
    part_type: d.part_type || null, vehicle: d.vehicle || null, equiv_code: d.equiv_code || null,
    measure_mm: d.measure_mm === '' ? null : Number(d.measure_mm),
  }
  return unwrap(await supabase.rpc('upsert_product', { p_id: id, p_data: data })) as ProductFull
}

export async function adjustStock(key: string, items: { product_id: string; new_qty: number }[], reason: string): Promise<AdjustResult> {
  return unwrap(await supabase.rpc('adjust_stock', { p_key: key, p_items: items, p_reason: reason })) as AdjustResult
}

export async function importProducts(key: string, rows: unknown[], updatePrices: boolean): Promise<ImportResult> {
  return unwrap(await supabase.rpc('import_products', { p_key: key, p_rows: rows as never, p_update_prices: updatePrices })) as ImportResult
}

export interface ReceiveResult {
  number: string
  products: number
  units: number
  items: { product_id: string; code: string; name: string; before: number; after: number }[]
}

export async function receiveGoods(key: string, items: { product_id: string; qty: number }[], note: string): Promise<ReceiveResult> {
  return unwrap(await supabase.rpc('receive_goods', { p_key: key, p_items: items, p_note: note || null })) as ReceiveResult
}

/** Asocia el código de barras del envase (el que se escanea) a un producto. */
export async function linkBarcode(productId: string, ean: string): Promise<void> {
  unwrap(await supabase.rpc('upsert_product', { p_id: productId, p_data: { ean } }))
}

export interface DeleteResult { deleted: number; archived: number }

/** Sin historial se elimina; con historial (conteos, ingresos, ventas) se archiva y el historial queda. */
export async function deleteProducts(ids: string[]): Promise<DeleteResult> {
  return unwrap(await supabase.rpc('delete_products', { p_ids: ids })) as DeleteResult
}

export async function restoreProduct(id: string): Promise<void> {
  unwrap(await supabase.rpc('upsert_product', { p_id: id, p_data: { active: true } }))
}
