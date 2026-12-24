import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { DOC_FILTERS, DOC_KIND_LABEL, docStatus, type DocFilter } from '@/domain/documents'
import { formatMoney, toCents } from '@/lib/money'
import { useDebounced } from '@/lib/useDebounced'
import { Icon } from '@/ui/icons'
import { StatementModal } from '../clients/StatementModal'
import { QuoteModal } from '../quotes/QuoteModal'
import { ReturnViewModal } from '../returns/ReturnModal'
import { ClientPickModal } from '../sales/ClientPickModal'
import { PaymentViewModal } from '../sales/PaymentViewModal'
import { SaleModal } from '../sales/SaleModal'
import { listDocuments, type DocRow } from './api'

const PAGE = 50
const whenShort = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' })
const when = (iso: string) => new Date(iso).toLocaleString('es-AR', {
  day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires',
})

export function DocumentsPage() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<DocFilter>('all')
  const [limit, setLimit] = useState(PAGE)
  const [open, setOpen] = useState<DocRow | null>(null)
  const [picking, setPicking] = useState(false)
  const [statementFor, setStatementFor] = useState<string | null>(null)
  const dq = useDebounced(q.trim(), 200)
  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ['documents', dq, kind, limit],
    queryFn: () => listDocuments(dq, kind, limit),
    placeholderData: keepPreviousData,
  })
  const rows = data?.rows ?? []
  const choose = (k: DocFilter) => { setKind(k); setLimit(PAGE) }
  const openRow = (r: DocRow) => setOpen(r)

  return (
    <div className="page in">
      <p className="lead">Remitos, presupuestos, recibos, devoluciones y resúmenes de cuenta: todo lo emitido, guardado y listo para imprimir.</p>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <div className="sfield" style={{ flex: 1, minWidth: 220 }}>
            <Icon name="search" />
            <input className="input" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE) }} placeholder="Buscar por cliente o número" aria-label="Buscar documento" autoComplete="off" />
          </div>
          <button className="btn" onClick={() => setPicking(true)}><Icon name="documentos" />Resumen de cuenta</button>
          <button className="btn primary hide-m" onClick={() => navigate('/venta')}><Icon name="plus" />Nueva venta o presupuesto</button>
        </div>
        <div className="chips scroll" style={{ marginBottom: 8 }}>
          {DOC_FILTERS.map((f) => (
            <button key={f.key} className="chip" aria-pressed={kind === f.key} onClick={() => choose(f.key)}>
              {f.label}{data && <span className="n">{data.counts[f.key]}</span>}
            </button>
          ))}
        </div>
        {error ? <div className="callout bad"><Icon name="alert" /><div>No pudimos leer los documentos.</div></div> : isLoading ? <div className="empty">Cargando…</div> : rows.length === 0 ? (
          <div className="empty"><b>No hay documentos con ese filtro</b>{kind === 'all' && !dq ? 'Cuando registres una venta, un pago o un presupuesto, aparece acá.' : 'Probá con otra búsqueda o tipo.'}</div>
        ) : (
          <>
          <div className="doclist" role="list">
            {rows.map((r) => {
              const [badge, label] = docStatus(r.kind, r.status, r.method)
              return (
                <button key={`m-${r.kind}-${r.id}`} type="button" role="listitem" className="doc" onClick={() => openRow(r)}>
                  <b>{DOC_KIND_LABEL[r.kind]} <span className="mono muted" style={{ fontWeight: 500, fontSize: 12 }}>{r.number.replace(/^0001-0*/, 'N.º ')}</span></b>
                  <span className="amt" style={r.status === 'anulado' ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined}>{formatMoney(toCents(r.total))}</span>
                  <span className="meta">{r.client_name ?? 'Mostrador'} · {whenShort(r.at)}</span>
                  <span className={`badge ${badge}`}>{label}</span>
                </button>
              )
            })}
          </div>
          <div className="tbl-wrap doctable">
            <table className="tbl">
              <thead><tr><th>Documento</th><th>Cliente</th><th className="hs">Fecha</th><th className="r">Importe</th><th>Estado</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const [badge, label] = docStatus(r.kind, r.status, r.method)
                  return (
                    <tr key={`${r.kind}-${r.id}`} tabIndex={0} onClick={() => openRow(r)} onKeyDown={(e) => { if (e.key === 'Enter') openRow(r) }} style={{ cursor: 'pointer' }}>
                      <td><span className="pname">{DOC_KIND_LABEL[r.kind]}</span><span className="psub mono">{r.number}</span></td>
                      <td>{r.client_name ?? 'Mostrador'}</td>
                      <td className="num hs muted">{when(r.at)}</td>
                      <td className="r num"><b style={r.status === 'anulado' ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined}>{formatMoney(toCents(r.total))}</b></td>
                      <td><span className={`badge ${badge}`}>{label}</span></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
        {data && data.total > rows.length && (
          <div style={{ textAlign: 'center', marginTop: 10 }}>
            <button className="btn" disabled={isFetching} onClick={() => setLimit((l) => l + PAGE)}>Ver {Math.min(PAGE, data.total - rows.length)} más</button>
          </div>
        )}
      </div>

      {open?.kind === 'remito' && <SaleModal id={open.id} onClose={() => setOpen(null)} />}
      {open?.kind === 'presupuesto' && <QuoteModal id={open.id} onClose={() => setOpen(null)} />}
      {open?.kind === 'recibo' && <PaymentViewModal id={open.id} onClose={() => setOpen(null)} />}
      {open?.kind === 'devolucion' && <ReturnViewModal id={open.id} onClose={() => setOpen(null)} />}
      {open?.kind === 'resumen' && open.client_id && <StatementModal clientId={open.client_id} savedId={open.id} onClose={() => setOpen(null)} />}
      {picking && <ClientPickModal counter={false} sub="Elegí de quién querés el resumen de cuenta." onClose={() => setPicking(false)} onPick={(c) => { setPicking(false); if (c) setStatementFor(c.id) }} />}
      {statementFor && <StatementModal clientId={statementFor} onClose={() => setStatementFor(null)} />}
    </div>
  )
}
