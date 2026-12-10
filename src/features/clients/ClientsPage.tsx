import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { creditUse, formatCuit, withRunningBalance } from '@/domain/clients'
import { formatShortDateTime } from '@/lib/dates'
import { formatMoney, toCents } from '@/lib/money'
import { useDebounced } from '@/lib/useDebounced'
import { Icon } from '@/ui/icons'
import type { ClientFilter, ClientRow } from './api'
import { ClientFormModal } from './ClientForm'
import { useClient, useClientAging, useClientLedger, useClients } from './hooks'

const FILTERS: { key: ClientFilter; label: string }[] = [
  { key: 'all', label: 'Todos' }, { key: 'debt', label: 'Con deuda' }, { key: 'overdue', label: 'Vencidos' }, { key: 'over', label: 'Excedidos' },
]
const money = (pesos: number) => formatMoney(toCents(pesos))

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
            : rows.length === 0 ? <div className="empty"><b>{q || filter !== 'all' ? 'Sin resultados' : 'Todavía no cargaste clientes'}</b>{q || filter !== 'all' ? 'Probá con otro filtro o nombre.' : 'Tocá “Nuevo” para cargar el primer taller.'}</div>
            : (
              <div className="list">
                {rows.map((c) => <ClientItem key={c.id} c={c} active={c.id === selectedId} onClick={() => select(c.id)} />)}
              </div>
            )}
          {hasNextPage && <p style={{ marginTop: 10 }}><button className="btn sm" onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>{isFetchingNextPage ? 'Cargando…' : `Ver más (${total - rows.length})`}</button></p>}
        </div>

        <div style={{ flex: '2 1 380px', minWidth: 0 }}>
          {selectedId && client ? <ClientDetail id={selectedId} onEdit={() => setForm('edit')} /> : (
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
      <div className="t"><b>{c.name}</b><span>{c.city ?? 'Sin localidad'}{c.overdue > 0 ? ` · vencido ${money(c.overdue)}` : ''}</span></div>
      {c.over_limit && <span className="badge b-out">Pasó el límite</span>}
      <b className="num" style={{ minWidth: 80, textAlign: 'right', color: bal > 0 ? 'var(--ink)' : 'var(--muted)' }}>{bal < 0 ? `a favor ${formatMoney(-bal)}` : formatMoney(bal)}</b>
    </div>
  )
}

function ClientDetail({ id, onEdit }: { id: string; onEdit: () => void }) {
  const { data: c } = useClient(id)
  const { data: ledger = [] } = useClientLedger(id)
  const { data: aging } = useClientAging(id)
  if (!c) return null

  const lines = withRunningBalance(ledger.map((l) => ({ at: l.at, description: l.description, debit: toCents(l.debit), credit: toCents(l.credit) })))
  const balance = lines.length ? lines[lines.length - 1]!.balance : 0
  const use = creditUse(balance, toCents(c.credit_limit))
  const tramos: [string, number][] = [['0 a 15 días', aging?.d0_15 ?? 0], ['16 a 30', aging?.d16_30 ?? 0], ['31 a 60', aging?.d31_60 ?? 0], ['Más de 60', aging?.d60_plus ?? 0]]
  const stateBadge = use.state === 'over' ? <span className="badge b-out">Pasó el límite</span> : use.state === 'near' ? <span className="badge b-low">Cerca del límite</span> : balance > 0 ? <span className="badge b-info">Con deuda</span> : <span className="badge b-ok">Al día</span>

  return (
    <div className="card">
      <h2>
        {c.name} {stateBadge}
        <span className="row"><button className="btn sm" onClick={onEdit}><Icon name="edit" />Editar</button></span>
      </h2>
      <p className="muted" style={{ marginBottom: 14 }}>
        {[c.city, c.phone, c.cuit ? `CUIT ${formatCuit(c.cuit)}` : null].filter(Boolean).join(' · ') || 'Sin datos de contacto'}
      </p>

      <div className="grid g3" style={{ marginBottom: 14 }}>
        <div className="tile"><small>Debe</small><b className="num">{balance < 0 ? `a favor ${formatMoney(-balance)}` : formatMoney(balance)}</b></div>
        <div className="tile"><small>Límite de crédito</small><b className="num">{use.state === 'none' ? 'Sin límite' : formatMoney(toCents(c.credit_limit))}</b>
          <em>{use.available !== null ? (use.available >= 0 ? `Disponible ${formatMoney(use.available)}` : `Se pasó ${formatMoney(-use.available)}`) : 'No alerta'}</em></div>
        <div className={`tile ${(aging?.d60_plus ?? 0) > 0 ? 'alert' : ''}`}><small>Más de 60 días</small><b className="num">{formatMoney(toCents(aging?.d60_plus ?? 0))}</b></div>
      </div>

      {use.state !== 'none' && (
        <div style={{ marginBottom: 14 }} aria-label={`Usó el ${Math.round(use.pct)} % del crédito`}>
          <div style={{ height: 8, borderRadius: 99, background: 'var(--surface-2)', overflow: 'hidden' }}>
            <div style={{ width: `${Math.min(100, use.pct)}%`, height: '100%', background: use.state === 'over' ? 'var(--bad)' : use.state === 'near' ? 'var(--warn)' : 'var(--good)' }} />
          </div>
        </div>
      )}

      <h3 style={{ fontSize: 13, margin: '0 0 6px' }}>Antigüedad de la deuda</h3>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(4,minmax(0,1fr))', marginBottom: 16, gap: 8 }}>
        {tramos.map(([label, v]) => (
          <div key={label} className="tile" style={{ padding: '10px 12px' }}><small>{label}</small><b className="num" style={{ fontSize: 16 }}>{formatMoney(toCents(v))}</b></div>
        ))}
      </div>

      <h3 style={{ fontSize: 13, margin: '0 0 6px' }}>Cuenta corriente</h3>
      {lines.length === 0 ? <div className="empty"><b>Sin movimientos</b>Las ventas a cuenta y los pagos van a aparecer acá.</div> : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Fecha</th><th>Detalle</th><th className="r">Debe</th><th className="r">Haber</th><th className="r">Saldo</th></tr></thead>
            <tbody>
              {[...lines].reverse().map((l, i) => (
                <tr key={i}>
                  <td>{formatShortDateTime(l.at).split(' ')[0]}</td><td>{l.description}</td>
                  <td className="r num">{l.debit ? formatMoney(l.debit) : ''}</td><td className="r num">{l.credit ? formatMoney(l.credit) : ''}</td>
                  <td className="r num"><b>{formatMoney(l.balance)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {c.notes && <p className="muted" style={{ marginTop: 12, fontSize: 12.5 }}>{c.notes}</p>}
    </div>
  )
}
