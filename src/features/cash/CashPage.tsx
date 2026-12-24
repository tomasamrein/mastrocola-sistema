import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { cashTotals, longDay, previousDay, type CashDay } from '@/domain/cash'
import { arDate } from '@/lib/dates'
import { formatMoney, toCents } from '@/lib/money'
import { supabase } from '@/lib/supabase'
import { Icon } from '@/ui/icons'
import { usePrint } from '@/ui/Print'
import type { Business } from '../stock/api'
import { useBusiness } from '../stock/hooks'

async function getCashDay(date: string): Promise<CashDay> {
  const { data, error } = await supabase.rpc('cash_day', { p_date: date })
  if (error) throw new Error(error.message)
  return data as CashDay
}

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
  return (
    <>
      <div className="grid g2">
        <div className="tile" style={{ boxShadow: 'none' }}>
          <small>Efectivo en caja</small><b className="num">{formatMoney(t.cash)}</b>
          <em>{pesos(c.sales_cash)} ventas · {pesos(c.payments_cash)} cobros{c.refunds_cash > 0 ? ` · −${pesos(c.refunds_cash)} reintegros` : ''}</em>
        </div>
        <div className="tile" style={{ boxShadow: 'none' }}>
          <small>Transferencias</small><b className="num">{formatMoney(t.transfer)}</b>
          <em>{pesos(c.sales_transfer)} ventas · {pesos(c.payments_transfer)} cobros{c.refunds_transfer > 0 ? ` · −${pesos(c.refunds_transfer)} reintegros` : ''}</em>
        </div>
      </div>
      <div style={{ marginTop: 14 }}>
        <div className="sumrow"><span>Ventas del día ({c.sales_count})</span><b className="num">{pesos(c.sales_total)}</b></div>
        <div className="sumrow"><span>…de las cuales a cuenta corriente (no entran a la caja)</span><b className="num">{pesos(c.sales_account)}</b></div>
        <div className="sumrow"><span>Cobros de cuenta corriente ({c.payments_count})</span><b className="num">{formatMoney(t.payments)}</b></div>
        {c.returns_count > 0 && <div className="sumrow"><span>Devoluciones ({c.returns_count}): reintegrado en el momento</span><b className="num">−{formatMoney(t.refunds)}</b></div>}
        {c.returns_account > 0 && <div className="sumrow"><span>Devoluciones descontadas de cuentas corrientes</span><b className="num">{pesos(c.returns_account)}</b></div>}
        <div className="total"><span>Total cobrado</span><b className="num">{formatMoney(t.collected)}</b></div>
      </div>
      {c.sales_count === 0 && c.payments_count === 0 && c.returns_count === 0 && <p className="muted" style={{ marginTop: 12, fontSize: 12.5 }}>No hubo movimientos este día.</p>}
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
