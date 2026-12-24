import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { cashTotals, longDay, previousDay, type CashDay } from '@/domain/cash'
import { arDate } from '@/lib/dates'
import { formatMoney, toCents } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { usePrint } from '@/ui/Print'
import type { Business } from '../stock/api'
import { useBusiness } from '../stock/hooks'
import { getCashDay } from './api'

const pesos = (n: number) => formatMoney(toCents(n))
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Cierre de caja: qué tendría que haber en la caja y en el banco al terminar el día. Es un reporte, no se guarda. */
export function CashPage() {
  const today = arDate()
  const yesterday = previousDay(today)
  const [date, setDate] = useState(today)
  const print = usePrint()
  const { data: biz } = useBusiness()
  const { data: c, isLoading, error } = useQuery({ queryKey: ['cash-day', date], queryFn: () => getCashDay(date) })

  return (
    <div className="page in">
      <p className="lead">Qué tendría que haber en la caja y en el banco: ventas de contado y cobros de cuenta corriente, menos lo reintegrado por devoluciones.</p>
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <div className="seg" role="group" aria-label="Día">
            <button aria-pressed={date === today} onClick={() => setDate(today)}>Hoy</button>
            <button aria-pressed={date === yesterday} onClick={() => setDate(yesterday)}>Ayer</button>
          </div>
          <input className="input" type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Elegir otro día" style={{ width: 160 }} />
          <span className="muted" style={{ flex: 1 }}>{longDay(date)}</span>
          <button className="btn primary" disabled={!c} onClick={() => c && print(<CashPaper c={c} biz={biz} />)}><Icon name="print" />Imprimir cierre</button>
        </div>
        {error ? <div className="callout bad"><Icon name="alert" /><div>No pudimos calcular la caja de ese día.</div></div> : isLoading || !c ? <div className="empty">Cargando…</div> : <CashBody c={c} />}
      </div>
    </div>
  )
}

function CashBody({ c }: { c: CashDay }) {
  const t = cashTotals(c)
  const nothing = c.sales_count === 0 && c.payments_count === 0 && c.returns_count === 0
  const cell = (n: number, neg = false) => (n ? <td className={neg ? 'neg' : undefined}>{neg ? '−' : ''}{pesos(n)}</td> : <td className="muted">—</td>)
  return (
    <>
      <div className="cash-hero">
        <div className="tile hero">
          <small>Total cobrado</small><b className="num">{formatMoney(t.collected)}</b>
          <em>{plural(c.sales_count, 'venta', 'ventas')} · {plural(c.payments_count, 'cobro', 'cobros')}{c.returns_count ? ` · ${plural(c.returns_count, 'devolución', 'devoluciones')}` : ''}</em>
        </div>
        <div className="tile" style={{ boxShadow: 'none' }}><small>Efectivo en caja</small><b className="num">{formatMoney(t.cash)}</b><em>lo que tiene que haber en el cajón</em></div>
        <div className="tile" style={{ boxShadow: 'none' }}><small>Transferencias</small><b className="num">{formatMoney(t.transfer)}</b><em>lo que entró al banco</em></div>
      </div>
      {nothing ? (
        <div className="empty" style={{ marginTop: 18 }}><b>No hubo movimientos este día</b>Elegí otro día con el calendario.</div>
      ) : (
        <>
          <table className="cash-grid">
            <thead><tr><th>Detalle</th><th>Efectivo</th><th>Transferencia</th></tr></thead>
            <tbody>
              <tr><td>Ventas de contado</td>{cell(c.sales_cash)}{cell(c.sales_transfer)}</tr>
              <tr><td>Cobros de cuenta corriente</td>{cell(c.payments_cash)}{cell(c.payments_transfer)}</tr>
              {(c.refunds_cash > 0 || c.refunds_transfer > 0) && <tr><td>Reintegros por devoluciones</td>{cell(c.refunds_cash, true)}{cell(c.refunds_transfer, true)}</tr>}
              <tr className="tot"><td>Total</td><td>{formatMoney(t.cash)}</td><td>{formatMoney(t.transfer)}</td></tr>
            </tbody>
          </table>
          <div className="cash-aside">
            <span>Vendido en el día: <b>{pesos(c.sales_total)}</b></span>
            <span>A cuenta corriente (no entra a la caja): <b>{pesos(c.sales_account)}</b></span>
            {c.returns_account > 0 && <span>Devoluciones descontadas de cuentas: <b>{pesos(c.returns_account)}</b></span>}
          </div>
        </>
      )}
    </>
  )
}

function CashPaper({ c, biz }: { c: CashDay; biz: Business | undefined }) {
  const t = cashTotals(c)
  return (
    <div className="paper">
      <div className="hd">
        <div className="lg"><div className="mk">{(biz?.name ?? 'M')[0]}</div><div><h3>{biz?.name ?? 'MAS Repuestos'}</h3></div></div>
        <div className="meta"><b>CIERRE DE CAJA</b><br />{longDay(c.date)}</div>
      </div>
      <div className="tots">
        <div><span>Ventas de contado en efectivo</span><span>{pesos(c.sales_cash)}</span></div>
        <div><span>Cobros de cuenta corriente en efectivo</span><span>{pesos(c.payments_cash)}</span></div>
        {c.refunds_cash > 0 && <div><span>Reintegros en efectivo</span><span>−{pesos(c.refunds_cash)}</span></div>}
        <div className="g"><span>EFECTIVO EN CAJA</span><span>{formatMoney(t.cash)}</span></div>
        <div><span>Ventas de contado por transferencia</span><span>{pesos(c.sales_transfer)}</span></div>
        <div><span>Cobros de cuenta corriente por transferencia</span><span>{pesos(c.payments_transfer)}</span></div>
        {c.refunds_transfer > 0 && <div><span>Reintegros por transferencia</span><span>−{pesos(c.refunds_transfer)}</span></div>}
        <div className="g"><span>TRANSFERENCIAS</span><span>{formatMoney(t.transfer)}</span></div>
        <div><span>{plural(c.sales_count, 'venta', 'ventas')} en total (a cuenta corriente: {pesos(c.sales_account)})</span><span>{pesos(c.sales_total)}</span></div>
        <div className="g"><span>TOTAL COBRADO</span><span>{formatMoney(t.collected)}</span></div>
      </div>
      <p className="fine">Reporte interno, sin validez fiscal.</p>
    </div>
  )
}
