import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useProducts, useSummary } from '@/features/stock/hooks'
import type { StockFilters } from '@/features/stock/api'
import { StatusBadge } from '@/features/stock/status'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'

const FILTERS: StockFilters = { q: '', status: 'alert', shelf: '', supplier: '', dictionary: '', sort: 'status', dir: 'asc' }

/** Campana de pendientes: productos sin stock o bajo el mínimo, y cuántos faltan contar. */
export function AlertsBell() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const { data: s } = useSummary()
  const alerts = (s?.out_count ?? 0) + (s?.low_count ?? 0)
  const uncounted = s?.uncounted ?? 0
  const { data: pages, isLoading } = useProducts(FILTERS, open)
  const rows = useMemo(() => (pages?.pages[0]?.rows ?? []).slice(0, 8), [pages])
  const go = (to: string) => { setOpen(false); navigate(to) }

  return (
    <>
      <button type="button" className="ibtn" onClick={() => setOpen(true)} aria-label={alerts ? `Pendientes: ${alerts} para reponer` : 'Pendientes'} title="Pendientes">
        <Icon name="bell" />
        {alerts > 0 && <span className="dot">{alerts > 99 ? '99+' : alerts}</span>}
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title="Pendientes" sub={alerts || uncounted ? undefined : 'Todo en orden por ahora.'}
        footer={<button className="btn" onClick={() => setOpen(false)}>Cerrar</button>}>
        {alerts > 0 && (
          <>
            <h3 style={{ fontSize: 13, margin: '0 0 6px' }}>Para reponer ({alerts})</h3>
            <div className="list">
              {isLoading ? <div className="empty">Cargando…</div> : rows.map((p) => (
                <div className="li click" key={p.id} role="button" tabIndex={0}
                  onClick={() => go(`/stock?q=${encodeURIComponent(p.code ?? p.name)}`)}
                  onKeyDown={(e) => { if (e.key === 'Enter') go(`/stock?q=${encodeURIComponent(p.code ?? p.name)}`) }}>
                  <div className="t"><b>{p.name}</b><span>{p.code ?? 'sin código'} · hay {p.stock}, mínimo {p.min_stock}</span></div>
                  <StatusBadge status={p.status} />
                </div>
              ))}
            </div>
            {alerts > rows.length && !isLoading && (
              <p style={{ marginTop: 8 }}><button className="btn sm" onClick={() => go('/stock?estado=alert')}>Ver los {alerts} en Stock</button></p>
            )}
          </>
        )}
        {uncounted > 0 && (
          <div className="callout" style={{ marginTop: alerts ? 14 : 0 }}>
            <Icon name="scan" />
            <div><b>{uncounted.toLocaleString('es-AR')} productos sin contar.</b>{' '}
              <button className="btn sm" onClick={() => go('/stock/conteo')}>Contar stock</button></div>
          </div>
        )}
        {!alerts && !uncounted && <div className="empty"><b>Sin pendientes</b>No hay nada para reponer ni para contar.</div>}
      </Modal>
    </>
  )
}
