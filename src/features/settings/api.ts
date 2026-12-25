import type { AuditFilter, AuditRow } from '@/domain/audit'
import { toCsv } from '@/domain/csv'
import { supabase } from '@/lib/supabase'

export async function listAudit(filter: AuditFilter, limit: number): Promise<{ rows: AuditRow[]; total: number }> {
  const { data, error } = await supabase.rpc('list_audit', { p_action: filter, p_limit: limit, p_offset: 0 })
  if (error) throw new Error(error.message)
  const rows = data as (AuditRow & { total_count: number })[]
  return { rows, total: rows[0]?.total_count ?? 0 }
}

/** Lee una tabla entera de a 1.000 filas (el límite de la API). */
async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return out
  }
}

const day = (iso: string) => new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })

export type ExportKind = 'productos' | 'clientes' | 'movimientos'

/** Arma el CSV de cada exportación. Los importes van en pesos con coma decimal. */
export async function buildExport(kind: ExportKind): Promise<string> {
  if (kind === 'productos') {
    type P = { code: string | null; ean: string | null; name: string; brand: string | null; shelf: string | null; stock: number; min_stock: number; cost: number; price: number; suppliers: { name: string } | null }
    const rows = await readAll<P>((a, b) => supabase.from('products')
      .select('code,ean,name,brand,shelf,stock,min_stock,cost,price,suppliers(name)')
      .eq('active', true).eq('stocked', true).order('name').range(a, b) as unknown as PromiseLike<{ data: P[] | null; error: { message: string } | null }>)
    return toCsv(['Código', 'Código de barras', 'Nombre', 'Marca', 'Estantería', 'Proveedor', 'Stock', 'Mínimo', 'Costo', 'Precio'],
      rows.map((p) => [p.code, p.ean, p.name, p.brand, p.shelf, p.suppliers?.name ?? null, p.stock, p.min_stock, Number(p.cost), Number(p.price)]))
  }
  if (kind === 'clientes') {
    type C = { id: string; name: string; city: string | null; phone: string | null; cuit: string | null; credit_limit: number; active: boolean }
    const [clients, balances] = await Promise.all([
      readAll<C>((a, b) => supabase.from('clients').select('id,name,city,phone,cuit,credit_limit,active').order('name').range(a, b)),
      readAll<{ client_id: string; balance: number }>((a, b) => supabase.from('client_balance').select('client_id,balance').range(a, b)),
    ])
    const bal = new Map(balances.map((x) => [x.client_id, Number(x.balance)]))
    return toCsv(['Nombre', 'Localidad', 'Teléfono', 'CUIT', 'Límite de crédito', 'Saldo', 'Activo'],
      clients.map((c) => [c.name, c.city, c.phone, c.cuit, Number(c.credit_limit), bal.get(c.id) ?? 0, c.active ? 'Sí' : 'No']))
  }
  type M = { created_at: string; type: string; qty: number; reason: string | null; products: { code: string | null; name: string } | null }
  const rows = await readAll<M>((a, b) => supabase.from('stock_movements')
    .select('created_at,type,qty,reason,products(code,name)').order('created_at', { ascending: false }).range(a, b) as unknown as PromiseLike<{ data: M[] | null; error: { message: string } | null }>)
  return toCsv(['Fecha', 'Código', 'Producto', 'Tipo', 'Cantidad', 'Motivo'],
    rows.map((m) => [day(m.created_at), m.products?.code ?? null, m.products?.name ?? null, m.type, m.qty, m.reason]))
}
