import type { ReorderRow } from '@/domain/reorder'
import { supabase } from '@/lib/supabase'

export type StatusKey = 'ok' | 'low' | 'out' | 'uncounted'
export type StatusFilter = 'all' | 'uncounted' | 'out' | 'low' | 'alert' | 'ok' | 'archived' | 'catalog'
export type SortKey = 'name' | 'code' | 'shelf' | 'stock' | 'price' | 'margin' | 'status'

export interface ProductRow {
  id: string
  /** null hasta que el producto se clasifica en el diccionario */
  code: string | null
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
  supplier: string | null
  dictionary: string | null
  stocked: boolean
}

export interface StockFilters {
  q: string
  status: StatusFilter
  shelf: string
  /** id del proveedor, '-' = sin proveedor, '' = todos */
  supplier: string
  /** id de la entrada del diccionario, '-' = sin clasificar, '' = todas */
  dictionary: string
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
  catalog_count: number
}

export interface Shelf { code: string; aisle: string; name: string; active: boolean }

export interface ProductFull {
  id: string
  code: string | null
  supplier_id: string | null
  dictionary_id: string | null
  category_id: string | null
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
  supplier_id: string
  /** solo sirve mientras el producto no tiene código: al elegirla se genera (CE-001) */
  dictionary_id: string
  /** rubro ('' = sin rubro) */
  category_id: string
}

export interface Equivalent {
  id: string
  code: string | null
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
  items: { product_id: string; code: string | null; name: string; before: number; after: number; diff: number }[]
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
      p_shelf: f.shelf || null,
      p_supplier: f.supplier || null,
      p_dictionary: f.dictionary || null,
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
  return rows[0] ?? { total: 0, uncounted: 0, out_count: 0, low_count: 0, ok_count: 0, units: 0, value_cost: 0, value_price: 0, catalog_count: 0 }
}

export interface BusinessSettings { debt_days?: number; reorder_factor?: number; doc_footer?: string }
export interface Business {
  name: string; owner_name: string | null; address: string | null; phone: string | null; email: string | null
  cuit: string | null; tax_condition: string | null; settings: BusinessSettings
}
export const DEFAULT_DOC_FOOTER = 'Documento interno, sin validez fiscal.'
/** Leyenda al pie de los documentos (se cambia en Ajustes). */
export const docFooter = (biz: Business | undefined) => biz?.settings?.doc_footer?.trim() || DEFAULT_DOC_FOOTER

export async function getBusiness(): Promise<Business> {
  const rows = unwrap(await supabase.from('business').select('name,owner_name,address,phone,email,cuit,tax_condition,settings').limit(1)) as Business[]
  return rows[0] ?? { name: 'MAS Repuestos', owner_name: null, address: null, phone: null, email: null, cuit: null, tax_condition: null, settings: {} }
}

export type BusinessInput = Omit<Business, 'settings'> & { debt_days: number; reorder_factor: number; doc_footer: string }
export async function updateBusiness(data: BusinessInput): Promise<void> {
  unwrap(await supabase.rpc('update_business', { p_data: data }))
}

export interface ShelfOverview {
  /** null = productos sin ubicación */
  code: string | null
  aisle: string | null
  name: string
  products: number
  units: number
  out_count: number
  low_count: number
  uncounted: number
}
export async function getShelfOverview(): Promise<ShelfOverview[]> {
  return unwrap(await supabase.rpc('shelf_overview')) as ShelfOverview[]
}

export async function getReorderPlan(): Promise<ReorderRow[]> {
  return unwrap(await supabase.rpc('reorder_plan')) as ReorderRow[]
}

export async function saveSupplierPhone(id: string, phone: string): Promise<void> {
  const res = await supabase.from('suppliers').update({ phone: phone.trim() || null }).eq('id', id)
  if (res.error) throw new Error(res.error.message)
}

export async function listShelves(): Promise<Shelf[]> {
  return unwrap(await supabase.from('shelves').select('code,aisle,name,active').eq('active', true).order('code')) as Shelf[]
}

export async function getProduct(id: string): Promise<ProductFull> {
  return unwrap(
    await supabase.from('products').select('id,code,ean,internal_ref,name,brand,shelf,min_stock,cost,price,stock,counted_at,active,part_type,vehicle,measure_mm,equiv_code,supplier_id,dictionary_id,category_id').eq('id', id).single(),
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
  const { dictionary_id, category_id, ...rest } = d
  const data = {
    ...rest,
    shelf: d.shelf || null, brand: d.brand || null, ean: d.ean || null, internal_ref: d.internal_ref || null,
    part_type: d.part_type || null, vehicle: d.vehicle || null, equiv_code: d.equiv_code || null, supplier_id: d.supplier_id || null,
    measure_mm: d.measure_mm === '' ? null : Number(d.measure_mm),
  }
  const saved = unwrap(await supabase.rpc('upsert_product', { p_id: id, p_data: data })) as ProductFull
  let reload = false
  if ((category_id || null) !== (saved.category_id ?? null)) { await setProductCategory([saved.id], category_id || null); reload = true }
  if (dictionary_id && !saved.code) { await assignDictionary([saved.id], dictionary_id); reload = true }
  return reload ? getProduct(saved.id) : saved
}

export async function adjustStock(key: string, items: { product_id: string; new_qty: number }[], reason: string): Promise<AdjustResult> {
  return unwrap(await supabase.rpc('adjust_stock', { p_key: key, p_items: items, p_reason: reason })) as AdjustResult
}

export async function importProducts(key: string, rows: unknown[], updatePrices: boolean, supplierId: string | null): Promise<ImportResult> {
  return unwrap(await supabase.rpc('import_products', { p_key: key, p_rows: rows as never, p_update_prices: updatePrices, p_supplier_id: supplierId })) as ImportResult
}

export interface Supplier { id: string; name: string; products: number }
export interface DictionaryEntry { id: string; name: string; prefix: string; products: number; coded: number }

export async function listSuppliers(): Promise<Supplier[]> {
  return unwrap(await supabase.rpc('list_suppliers')) as Supplier[]
}

/** Devuelve el proveedor con ese nombre o lo crea. */
export async function ensureSupplier(name: string): Promise<string> {
  return unwrap(await supabase.rpc('ensure_supplier', { p_name: name })) as string
}

export async function listDictionary(): Promise<DictionaryEntry[]> {
  return unwrap(await supabase.rpc('list_dictionary')) as DictionaryEntry[]
}

export async function saveDictionaryEntry(id: string | null, name: string, prefix: string): Promise<string> {
  return unwrap(await supabase.rpc('save_dictionary_entry', { p_id: id, p_name: name, p_prefix: prefix })) as string
}

/** Clasifica productos sin código: cada uno recibe el siguiente número de la entrada (CE-001, CE-002…). */
export async function assignDictionary(ids: string[], dictionaryId: string): Promise<{ assigned: number; skipped: number }> {
  return unwrap(await supabase.rpc('assign_dictionary', { p_ids: ids, p_dictionary: dictionaryId })) as { assigned: number; skipped: number }
}

/** Mueve varios productos a una estantería (null = sin ubicación). */
export async function moveProductsToShelf(ids: string[], shelf: string | null): Promise<{ moved: number; unchanged: number }> {
  return unwrap(await supabase.rpc('move_products_to_shelf', { p_ids: ids, p_shelf: shelf })) as { moved: number; unchanged: number }
}

export interface ReceiveResult {
  number: string
  products: number
  units: number
  total_cost: number
  items: { product_id: string; code: string | null; name: string; before: number; after: number }[]
}

export async function receiveGoods(key: string, items: { product_id: string; qty: number; unit_cost?: number | null }[], note: string): Promise<ReceiveResult> {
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

// ---------------------------------------------------------------- catálogo de proveedores
export interface CatalogImportResult { created: number; updated: number; unchanged: number; errors: { row: number; message: string }[] }
export interface CatalogHit {
  id: string
  supplier_id: string
  supplier: string
  code: string
  brand: string | null
  name: string
  ean: string | null
  /** precio de lista sin IVA; null = el proveedor no lo informa */
  cost: number | null
  /** 'ean' = coincide el código de barras · 'code' = coincide el código del proveedor */
  matched: 'ean' | 'code'
  /** si esta fila ya es un producto del sistema */
  product_id: string | null
}

export async function importCatalog(key: string, supplierId: string, rows: unknown[]): Promise<CatalogImportResult> {
  return unwrap(await supabase.rpc('import_catalog', { p_key: key, p_supplier_id: supplierId, p_rows: rows as never })) as CatalogImportResult
}

export async function findCatalog(code: string): Promise<CatalogHit[]> {
  return unwrap(await supabase.rpc('find_catalog', { p_code: code })) as CatalogHit[]
}

/** Busca en los catálogos por nombre, marca o código del proveedor (mínimo 3 letras). */
export async function searchCatalog(q: string): Promise<Omit<CatalogHit, 'matched'>[]> {
  return unwrap(await supabase.rpc('search_catalog', { p_q: q })) as Omit<CatalogHit, 'matched'>[]
}

/** Pasa una fila del catálogo a producto del sistema (queda con el proveedor elegido). Con `ean`, le guarda ese código de barras si no tiene. */
export async function adoptCatalogItem(catalogId: string, ean: string | null = null): Promise<{ id: string; supplier: string; created: boolean }> {
  return unwrap(await supabase.rpc('adopt_catalog_item', { p_catalog_id: catalogId, p_ean: ean })) as { id: string; supplier: string; created: boolean }
}

export interface CatalogRow extends Omit<CatalogHit, 'matched'> { total: number }

/** Una página del catálogo completo (todos los proveedores), con búsqueda y filtro de proveedor. */
export async function listCatalog(q: string, supplierId: string | null, offset: number, limit = 100): Promise<{ rows: CatalogRow[]; total: number }> {
  const rows = unwrap(await supabase.rpc('list_catalog', { p_q: q || null, p_supplier: supplierId, p_offset: offset, p_limit: limit })) as CatalogRow[]
  return { rows, total: rows[0]?.total ?? 0 }
}

/** Cuántos artículos hay en los catálogos de proveedor. */
export async function countCatalog(): Promise<number> {
  const { count, error } = await supabase.from('catalog_items').select('*', { count: 'exact', head: true })
  if (error) throw error
  return count ?? 0
}

export interface PurchaseMatch {
  query: string; matched: 'ean' | 'code' | 'ref'; id: string; code: string | null; name: string; shelf: string | null
  stock: number; counted: boolean; cost: number; price: number; supplier: string | null
}
/** Reconoce los códigos de una planilla de compras (código de barras, código propio o del proveedor). */
export async function matchPurchaseCodes(codes: string[]): Promise<PurchaseMatch[]> {
  const out: PurchaseMatch[] = []
  for (let i = 0; i < codes.length; i += 500) {
    out.push(...(unwrap(await supabase.rpc('match_purchase_codes', { p_codes: codes.slice(i, i + 500) })) as PurchaseMatch[]))
  }
  return out
}

// ---------------------------------------------------------------- rubros
export interface Category { id: string; name: string; products: number }
export async function listCategories(): Promise<Category[]> {
  return unwrap(await supabase.rpc('list_categories')) as Category[]
}
export async function saveCategory(id: string | null, name: string): Promise<{ id: string; name: string }> {
  return unwrap(await supabase.rpc('save_category', { p_id: id, p_name: name })) as { id: string; name: string }
}
export async function deleteCategory(id: string): Promise<{ released: number }> {
  return unwrap(await supabase.rpc('delete_category', { p_id: id })) as { released: number }
}
export async function setProductCategory(ids: string[], categoryId: string | null): Promise<{ changed: number; unchanged: number }> {
  return unwrap(await supabase.rpc('set_product_category', { p_ids: ids, p_category: categoryId })) as { changed: number; unchanged: number }
}
