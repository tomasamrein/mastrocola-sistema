import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useDebounced } from '@/lib/useDebounced'
import { formatMoney, toCents } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { QUOTE_STATUS_LABEL, type QuoteFilter, type QuoteStatus } from './api'
import { useQuotes } from './hooks'
import { QuoteModal } from './QuoteModal'

const FILTERS: { key: QuoteFilter; label: string }[] = [
  { key: 'all', label: 'Todos' }, { key: 'open', label: 'Abiertos' }, { key: 'expired', label: 'Vencidos' }, { key: 'converted', label: 'Convertidos' },
]
const BADGE: Record<QuoteStatus, string> = { open: 'b-info', expired: 'b-out', converted: 'b-ok' }
const dmy = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' })

export function QuotesPage() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<QuoteFilter>('all')
  const [openId, setOpenId] = useState<string | null>(null)
  const dq = useDebounced(q.trim(), 200)
  const { data, isLoading, error } = useQuotes(dq, status)
  const rows = data?.rows ?? []
  return (
    <div className="page in">
      <p className="lead">Los presupuestos que armaste desde “Nueva venta”. Valen 7 días y se convierten en venta con un toque.</p>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <div className="sfield" style={{ flex: 1, minWidth: 220 }}>
            <Icon name="search" />
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por cliente o número" aria-label="Buscar presupuesto" autoComplete="off" />
          </div>
          <button className="btn primary" onClick={() => navigate('/venta')}><Icon name="plus" />Nueva venta o presupuesto</button>
        </div>
        <div className="chips" style={{ marginBottom: 8 }}>
          {FILTERS.map((f) => <button key={f.key} className="chip" aria-pressed={status === f.key} onClick={() => setStatus(f.key)}>{f.label}</button>)}
        </div>
        {error ? <div className="callout bad"><Icon name="alert" /><div>No pudimos leer los presupuestos.</div></div> : isLoading ? <div className="empty">Cargando…</div> : rows.length === 0 ? (
          <div className="empty"><b>No hay presupuestos</b>{status === 'all' && !dq ? 'Armá un carrito en Nueva venta y tocá “Guardar presupuesto”.' : 'Probá con otro filtro.'}</div>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>N.º</th><th>Cliente</th><th className="hs">Fecha</th><th className="r">Total</th><th>Estado</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} tabIndex={0} onClick={() => setOpenId(r.id)} onKeyDown={(e) => { if (e.key === 'Enter') setOpenId(r.id) }} style={{ cursor: 'pointer' }}>
                    <td><span className="tag">{r.number}</span></td>
                    <td><span className="pname">{r.client_name ?? 'Mostrador'}</span></td>
                    <td className="hs muted">{dmy(r.at)}{r.status === 'open' && r.age_days > 0 ? ` · hace ${r.age_days} d.` : ''}</td>
                    <td className="r num"><b>{formatMoney(toCents(r.total))}</b></td>
                    <td><span className={`badge ${BADGE[r.status]}`}>{QUOTE_STATUS_LABEL[r.status]}{r.sale_number ? ` · ${r.sale_number}` : ''}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > rows.length && <p className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>Mostrando los {rows.length} más recientes de {data.total}. Afiná la búsqueda para ver otros.</p>}
      </div>
      {openId && <QuoteModal id={openId} onClose={() => setOpenId(null)} />}
    </div>
  )
}
