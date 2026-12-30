import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { creditUse, formatCuit, withRunningBalance } from '@/domain/clients'
import { formatShortDateTime } from '@/lib/dates'
import { friendlyError } from '@/lib/errors'
import { formatMoney, toCents } from '@/lib/money'
import { useDebounced } from '@/lib/useDebounced'
import { Icon } from '@/ui/icons'
import { useToast } from '@/ui/Toast'
import { restoreClient, type ClientFilter, type ClientRow } from './api'
import { ClientFormModal } from './ClientForm'
import { DeleteClientModal } from './DeleteClientModal'
import { METHOD_LABEL } from '../sales/api'
import { useClientProducts, useClientSales } from '../sales/hooks'
import { StatementModal } from './StatementModal'
import { PaymentModal } from '../sales/PaymentModal'
import { PaymentViewModal } from '../sales/PaymentViewModal'
import { ReturnViewModal } from '../returns/ReturnModal'
import { SaleModal } from '../sales/SaleModal'
import { useClient, useClientAging, useClientLedger, useClientStatements, useClients, useRefreshClients } from './hooks'

const FILTERS: { key: ClientFilter; label: string }[] = [
  { key: 'all', label: 'Todos' }, { key: 'debt', label: 'Con deuda' }, { key: 'overdue', label: 'Vencidos' }, { key: 'over', label: 'Excedidos' }, { key: 'idle', label: 'Sin comprar hace 30 días' },
  { key: 'archived', label: 'Archivados' },
]
const money = (pesos: number) => formatMoney(toCents(pesos))
const lastPurchase = (d: number | null) => (d === null ? 'sin compras' : d === 0 ? 'compró hoy' : d === 1 ? 'compró ayer' : `compró hace ${d} días`)

export function ClientsPage() {
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('id')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<ClientFilter>('all')
  const [form, setForm] = useState<'new' | 'edit' | null>(null)
  const dq = useDebounced(q, 200)
  const { data, isLoading, error, fetchNextPage, hasNextPage, isFetchingNextPage } = useClients(dq, filter)
  const rows = data?.pages.flatMap((p) => p.rows) ?? []
  const total = data?.pages[0]?.total ?? 0
  const select = (id: string | null) => setParams(id ? { id } : {}, { replace: true })
  const { data: client } = useClient(selectedId)

  return (
    <div className="page in">
      <p className="lead">Tus talleres y lo que te deben. Elegí uno para ver su cuenta corriente.</p>
      {error && <div className="callout bad" style={{ marginBottom: 16 }}><Icon name="alert" /><div>No pudimos leer los clientes. Revisá la conexión.</div></div>}

      <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
        <div className="card" style={{ flex: '1 1 320px', maxWidth: 400 }}>
          <div className="row" style={{ marginBottom: 10 }}>
            <div className="sfield" style={{ flex: 1 }}>
              <Icon name="search" />
              <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, localidad o CUIT" aria-label="Buscar cliente" />
            </div>
            <button className="btn primary" onClick={() => setForm('new')}><Icon name="plus" />Nuevo</button>
          </div>
          <div className="row" style={{ marginBottom: 8, gap: 6 }} role="group" aria-label="Filtrar clientes">
            {FILTERS.map((f) => (
              <button key={f.key} className={`chip ${filter === f.key ? 'on' : ''}`} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>{f.label}</button>
            ))}
          </div>
          {isLoading ? <div className="empty">Cargando…</div>
            : rows.length === 0 ? filter === 'archived' && !q ? <div className="empty"><b>No hay clientes archivados</b>Acá aparecen los clientes que eliminaste y tenían historial.</div>
            : <div className="empty"><b>{q || filter !== 'all' ? 'Sin resultados' : 'Todavía no cargaste clientes'}</b>{q || filter !== 'all' ? 'Probá con otro filtro o nombre.' : 'Tocá “Nuevo” para cargar el primer taller.'}</div>
            : (
              <div className="list">
                {rows.map((c) => <ClientItem key={c.id} c={c} active={c.id === selectedId} onClick={() => select(c.id)} />)}
              </div>
            )}
          {hasNextPage && <p style={{ marginTop: 10 }}><button className="btn sm" onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>{isFetchingNextPage ? 'Cargando…' : `Ver más (${total - rows.length})`}</button></p>}
        </div>

        <div style={{ flex: '2 1 380px', minWidth: 0 }}>
          {selectedId && client ? <ClientDetail id={selectedId} onEdit={() => setForm('edit')} onDeleted={() => select(null)} /> : (
            <div className="card"><div className="empty">Elegí un cliente de la lista para ver su cuenta.</div></div>
          )}
        </div>
      </div>

      {form === 'new' && <ClientFormModal client={null} onClose={() => setForm(null)} onSaved={(c) => select(c.id)} />}
      {form === 'edit' && client && <ClientFormModal client={client} onClose={() => setForm(null)} onSaved={() => {}} />}
    </div>
  )
}

function ClientItem({ c, active, onClick }: { c: ClientRow; active: boolean; onClick: () => void }) {
  const bal = toCents(c.balance)
  return (
    <div className="li click" role="button" tabIndex={0} aria-pressed={active} style={active ? { background: 'var(--accent-soft)' } : undefined}
      onClick={onClick} onKeyDown={(e) => { if (e.key === 'Enter') onClick() }}>
      <div className="t"><b>{c.name}</b><span>{c.city ?? 'Sin localidad'}{c.overdue > 0 ? ` · vencido ${money(c.overdue)}` : ''} · {lastPurchase(c.last_purchase_days)}</span></div>
      {c.over_limit && <span className="badge b-out">Pasó el límite</span>}
      <b className="num" style={{ minWidth: 80, textAlign: 'right', color: bal > 0 ? 'var(--ink)' : 'var(--muted)' }}>{bal < 0 ? `a favor ${formatMoney(-bal)}` : formatMoney(bal)}</b>
    </div>
  )
}

type Tab = 'cc' | 'compras' | 'prods' | 'res'
const TABS: [Tab, string][] = [['cc', 'Cuenta corriente'], ['compras', 'Compras'], ['prods', 'Qué compra'], ['res', 'Resúmenes']]
const dayMonth = (iso: string) => formatShortDateTime(iso).split(' ')[0]

function ClientDetail({ id, onEdit, onDeleted }: { id: string; onEdit: () => void; onDeleted: () => void }) {
  const navigate = useNavigate()
  const toast = useToast()
  const refresh = useRefreshClients()
  const [deleting, setDeleting] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [tab, setTab] = useState<Tab>('cc')
  const [paying, setPaying] = useState(false)
  const [viewSale, setViewSale] = useState<string | null>(null)
  const [viewPayment, setViewPayment] = useState<string | null>(null)
  const [viewReturn, setViewReturn] = useState<string | null>(null)
  const [statement, setStatement] = useState<{ saved?: string } | null>(null)
  const { data: c } = useClient(id)
  const { data: ledger = [] } = useClientLedger(id)
  const { data: aging } = useClientAging(id)
  const { data: sales = [] } = useClientSales(id)
  const { data: products = [] } = useClientProducts(id, tab === 'prods')
  const { data: statements = [] } = useClientStatements(tab === 'res' ? id : null)
  if (!c) return null

  const lines = withRunningBalance(ledger.map((l) => ({ at: l.at, kind: l.kind, srcId: l.src_id, description: l.description, debit: toCents(l.debit), credit: toCents(l.credit) })))
  const balance = lines.length ? lines[lines.length - 1]!.balance : 0
  const use = creditUse(balance, toCents(c.credit_limit))
  const tramos: [string, number][] = [['0 a 15 días', aging?.d0_15 ?? 0], ['16 a 30', aging?.d16_30 ?? 0], ['31 a 60', aging?.d31_60 ?? 0], ['Más de 60', aging?.d60_plus ?? 0]]
  const stateBadge = use.state === 'over' ? <span className="badge b-out">Pasó el límite</span> : use.state === 'near' ? <span className="badge b-low">Cerca del límite</span> : balance > 0 ? <span className="badge b-info">Con deuda</span> : <span className="badge b-ok">Al día</span>
  const lastBuy = sales[0]?.at
  const maxRev = Math.max(...products.map((p) => p.revenue), 1)
  // Qué se abre al tocar un movimiento del libro (remito, pago o devolución).
  const open = (kind: string): ((id: string) => void) | null =>
    kind === 'sale' ? setViewSale : kind === 'payment' || kind === 'payment_void' ? setViewPayment : kind === 'return' ? setViewReturn : null

  async function onRestore() {
    setRestoring(true)
    try {
      await restoreClient(id)
      toast('Cliente restaurado')
      refresh()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setRestoring(false)
    }
  }

  return (
    <div className="card">
      <h2>{c.name} {!c.active && <span className="badge b-mute">Archivado</span>} {stateBadge}</h2>
      <p className="muted" style={{ marginBottom: 4 }}>
        {[c.city, c.phone, c.cuit ? `CUIT ${formatCuit(c.cuit)}` : null].filter(Boolean).join(' · ') || 'Sin datos de contacto'}
      </p>
      <div className="cl-acts">
        <button className="btn primary" onClick={() => setPaying(true)}><Icon name="cash" />Registrar pago</button>
        {c.active && <button className="btn" onClick={() => navigate(`/venta?cliente=${id}`)}><Icon name="venta" />Nueva venta</button>}
        <button className="btn" onClick={() => setStatement({})}><Icon name="documentos" />Resumen de cuenta</button>
        {c.active ? (
          <>
            <button className="btn ghost" onClick={onEdit}><Icon name="edit" />Editar</button>
            <button className="btn danger" onClick={() => setDeleting(true)}>Eliminar</button>
          </>
        ) : <button className="btn" onClick={() => void onRestore()} disabled={restoring}>{restoring ? 'Restaurando…' : 'Restaurar cliente'}</button>}
      </div>
      {!c.active && <div className="callout warn" style={{ marginTop: 14 }}><Icon name="alert" /><div>Este cliente está archivado: no aparece en la lista y su deuda no suma en Inicio ni en Métricas. Su historial se conserva. Para volver a venderle, restauralo.</div></div>}

      <div className="kv">
        <div><small>Saldo a pagar</small><b className="num" style={balance > 0 ? undefined : { color: 'var(--good)' }}>{balance < 0 ? `a favor ${formatMoney(-balance)}` : balance > 0 ? formatMoney(balance) : 'Al día'}</b></div>
        <div><small>Límite de crédito</small><b className="num">{use.state === 'none' ? 'Sin límite' : formatMoney(toCents(c.credit_limit))}</b></div>
        <div><small>Disponible</small><b className="num" style={use.state === 'over' ? { color: 'var(--bad)' } : undefined}>{use.available === null ? '—' : formatMoney(Math.max(use.available, 0))}</b></div>
        <div><small>Última compra</small><b>{lastBuy ? new Date(lastBuy).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', timeZone: 'America/Argentina/Buenos_Aires' }) : '—'}</b></div>
      </div>

      {use.state !== 'none' && (
        <div aria-label={`Usó el ${Math.round(use.pct)} % del crédito`}>
          <div className={`pbar ${use.state === 'over' ? 'bad' : use.state === 'near' ? 'warn' : ''}`}><i style={{ width: `${Math.min(100, use.pct)}%` }} /></div>
          <div className="row muted" style={{ fontSize: 12, margin: '6px 0 10px' }}><span>{Math.round(use.pct)}% del límite usado</span></div>
        </div>
      )}

      {balance > 0 && (
        <div className="aging">
          {tramos.map(([label, v], i) => <div key={label} className={i >= 2 && v > 0 ? 'hot' : ''}><small>{label}</small><b className="num">{formatMoney(toCents(v))}</b></div>)}
        </div>
      )}

      <div className="tabs" role="tablist">
        {TABS.map(([k, label]) => <button key={k} role="tab" aria-pressed={tab === k} onClick={() => setTab(k)}>{label}</button>)}
      </div>

      {tab === 'cc' && (lines.length === 0 ? <div className="empty"><b>Sin movimientos</b>Las ventas a cuenta y los pagos van a aparecer acá.</div> : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Fecha</th><th>Detalle</th><th className="r">Debe</th><th className="r">Haber</th><th className="r">Saldo</th></tr></thead>
            <tbody>
              {[...lines].reverse().slice(0, 60).map((l) => (
                <tr key={`${l.kind}-${l.srcId}`} {...(open(l.kind) ? { tabIndex: 0, style: { cursor: 'pointer' }, onClick: () => open(l.kind)!(l.srcId), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') open(l.kind)!(l.srcId) } } : {})}>
                  <td className="num">{dayMonth(l.at)}</td><td style={l.kind === 'payment_void' ? { color: 'var(--muted)', textDecoration: 'line-through' } : undefined}>{l.description}</td>
                  <td className="r num">{l.debit ? formatMoney(l.debit) : ''}</td><td className="r num money-in">{l.credit ? formatMoney(l.credit) : ''}</td>
                  <td className="r num"><b>{formatMoney(l.balance)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      {tab === 'compras' && (sales.length === 0 ? <div className="empty"><b>Todavía no compró</b>Las ventas que le hagas van a aparecer acá.</div> : (
        <div className="list">
          {sales.map((s) => (
            <div key={s.id} className="li click" role="button" tabIndex={0} onClick={() => setViewSale(s.id)} onKeyDown={(e) => { if (e.key === 'Enter') setViewSale(s.id) }}>
              <div className="t"><b>{s.summary}</b><span>{formatShortDateTime(s.at)} · Remito {s.number}</span></div>
              <span className={`badge ${s.payment_type === 'cuenta' ? 'b-low' : 'b-ok'}`}>{s.payment_type === 'cuenta' ? 'Cuenta corriente' : METHOD_LABEL[s.payment_method!]}</span>
              <b className="num">{formatMoney(toCents(s.total))}</b>
            </div>
          ))}
        </div>
      ))}

      {tab === 'prods' && (products.length === 0 ? <div className="empty"><b>Todavía no compró</b>Acá vas a ver qué repuestos se lleva más.</div> : (
        <div>
          {products.map((p, i) => (
            <div className="rank" key={p.product_id}>
              <span className="n">{i + 1}</span>
              <span className="nm" title={p.name}>{p.name}<span className="muted" style={{ fontSize: 11.5 }}> · última {dayMonth(p.last_at)}</span></span>
              <div className="pbar"><i style={{ width: `${(p.revenue / maxRev) * 100}%` }} /></div>
              <span className="u num">{p.units} u.</span>
            </div>
          ))}
        </div>
      ))}

      {tab === 'res' && (statements.length === 0 ? <div className="empty"><b>Todavía no emitiste resúmenes</b>Tocá "Resumen de cuenta" para armar el primero.</div> : (
        <div className="list">
          {statements.map((r) => (
            <div key={r.id} className="li click" role="button" tabIndex={0} onClick={() => setStatement({ saved: r.id })} onKeyDown={(e) => { if (e.key === 'Enter') setStatement({ saved: r.id }) }}>
              <div className="t"><b>Resumen {r.number}</b><span>{formatShortDateTime(r.at)}</span></div>
              <b className="num">{formatMoney(toCents(r.balance))}</b>
            </div>
          ))}
        </div>
      ))}

      {c.notes && <p className="muted" style={{ marginTop: 12, fontSize: 12.5 }}>{c.notes}</p>}
      {paying && <PaymentModal clientId={id} clientName={c.name} balance={balance / 100} onClose={() => setPaying(false)} />}
      {viewSale && <SaleModal id={viewSale} onClose={() => setViewSale(null)} />}
      {viewPayment && <PaymentViewModal id={viewPayment} onClose={() => setViewPayment(null)} />}
      {statement && <StatementModal clientId={id} savedId={statement.saved} onClose={() => setStatement(null)} />}
      {viewReturn && <ReturnViewModal id={viewReturn} onClose={() => setViewReturn(null)} />}
      {deleting && <DeleteClientModal client={c} balance={balance} onClose={() => setDeleting(false)} onDone={onDeleted} />}
    </div>
  )
}
