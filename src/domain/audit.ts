import { formatMoney, toCents } from '@/lib/money'

/** Una fila de list_audit. `before`/`after` son los valores guardados por cada trigger o RPC. */
export interface AuditRow {
  id: number
  at: string
  action: string
  table_name: string
  record_id: string | null
  subject: string | null
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}

export type AuditFilter = 'all' | 'prices' | 'stock' | 'clients' | 'documents' | 'business'
export const AUDIT_FILTERS: { key: AuditFilter; label: string }[] = [
  { key: 'all', label: 'Todo' }, { key: 'prices', label: 'Precios' }, { key: 'stock', label: 'Stock' },
  { key: 'clients', label: 'Clientes' }, { key: 'documents', label: 'Devoluciones y anulaciones' }, { key: 'business', label: 'Negocio' },
]

const money = (v: unknown) => formatMoney(toCents(Number(v ?? 0)))
const num = (v: unknown) => (typeof v === 'number' || typeof v === 'string' ? String(v) : '—')
const change = (label: string, a: unknown, b: unknown, fmt: (v: unknown) => string) => `${label} ${fmt(a)} → ${fmt(b)}`

const BUSINESS_FIELDS: Record<string, string> = {
  name: 'nombre', owner_name: 'responsable', cuit: 'CUIT', tax_condition: 'condición de IVA',
  address: 'dirección', phone: 'teléfono', email: 'email', settings: 'reglas',
}

/** Título y detalle en castellano para mostrar un cambio del historial. */
export function describeAudit(r: AuditRow): { title: string; detail: string } {
  const b = r.before ?? {}
  const a = r.after ?? {}
  const who = r.subject ?? 'Producto'
  switch (r.action) {
    case 'price_change': {
      const parts: string[] = []
      if ('price' in a) parts.push(change('precio', b.price, a.price, money))
      if ('cost' in a) parts.push(change('costo', b.cost, a.cost, money))
      return { title: `Cambio de precio · ${who}`, detail: parts.join(' · ') }
    }
    case 'stock_adjust':
      return { title: `Ajuste de stock · ${who}`, detail: `${change('stock', b.stock, a.stock, num)}${a.reason ? ` · ${String(a.reason)}` : ''}` }
    case 'shelf_move':
      return { title: `Cambio de estantería · ${who}`, detail: change('', b.shelf ?? 'sin ubicación', a.shelf ?? 'sin ubicación', String).trim() }
    case 'product_update': {
      const keys = Object.keys(a).filter((k) => k !== 'code')
      const label: Record<string, string> = { name: 'nombre', min_stock: 'mínimo', active: 'activo' }
      return { title: `Producto editado · ${who}`, detail: keys.map((k) => label[k] ?? k).join(', ') }
    }
    case 'product_delete':
      return { title: `Producto eliminado · ${who}`, detail: b.stock !== undefined ? `tenía ${num(b.stock)} en stock` : '' }
    case 'credit_limit_change':
      return { title: `Límite de crédito · ${who}`, detail: change('', b.credit_limit, a.credit_limit, (v) => (Number(v) === 0 ? 'sin límite' : money(v))).trim() }
    case 'opening_balance_change':
      return { title: `Saldo inicial · ${who}`, detail: change('', b.opening_balance, a.opening_balance, money).trim() }
    case 'client_delete':
      return { title: `Cliente eliminado · ${who}`, detail: 'no tenía historial' }
    case 'client_archive':
      return { title: `Cliente archivado · ${who}`, detail: '' }
    case 'client_restore':
      return { title: `Cliente restaurado · ${who}`, detail: '' }
    case 'sale_over_limit':
      return { title: `Venta por encima del límite · ${who}`, detail: `límite ${money(a.limit)} · saldo luego de la venta ${money(a.balance_after)}` }
    case 'return_created':
      return { title: who, detail: `${money(a.total)}${a.reason ? ` · ${String(a.reason)}` : ''}` }
    case 'payment_voided':
      return { title: `${who} anulado`, detail: `${money(a.amount)}${a.reason ? ` · ${String(a.reason)}` : ''}` }
    case 'category_rename':
      return { title: 'Rubro renombrado', detail: change('', b.name, a.name, String).trim() }
    case 'category_delete':
      return { title: `Rubro borrado · ${String(b.name ?? '')}`, detail: Number(b.products) > 0 ? `${num(b.products)} productos quedaron sin rubro` : '' }
    case 'category_assign':
      return { title: a.name ? `Rubro ${String(a.name)}` : 'Productos sin rubro', detail: `${num(a.products)} ${Number(a.products) === 1 ? 'producto' : 'productos'}` }
    case 'business_update': {
      const keys = Object.keys(BUSINESS_FIELDS).filter((k) => JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null))
      return { title: 'Datos del negocio', detail: keys.length ? `cambió ${keys.map((k) => BUSINESS_FIELDS[k]).join(', ')}` : '' }
    }
    default:
      return { title: r.subject ?? r.action, detail: '' }
  }
}
