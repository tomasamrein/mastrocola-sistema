import { formatCuit } from '@/domain/clients'
import { formatMoney, toCents } from '@/lib/money'
import type { Business } from '../stock/api'
import { docFooter } from '../stock/api'
import { METHOD_LABEL, type PaymentDoc } from './api'
import { PaperHead } from './RemitoPaper'

const money = (pesos: number) => formatMoney(toCents(pesos))

/** Recibo de pago en papel. Si el pago se anuló, el papel lo dice bien grande. */
export function ReceiptPaper({ pay, biz }: { pay: PaymentDoc; biz: Business | undefined }) {
  const c = pay.client
  const inFavor = pay.balance_after !== null && pay.balance_after < 0
  return (
    <div className="paper">
      <PaperHead biz={biz} kind="Recibo" number={pay.number} at={pay.at} />
      <div className="cli">
        <div><b>{c.name}</b><br />{[c.city, c.cuit ? `CUIT ${formatCuit(c.cuit)}` : ''].filter(Boolean).join(' · ')}</div>
        <div>{c.phone ? `Tel. ${c.phone}` : ''}<br />Cobrado en {METHOD_LABEL[pay.method].toLowerCase()}</div>
      </div>
      <div className="tots">
        <div className="g"><span>RECIBIMOS</span><span>{money(pay.amount)}</span></div>
        {pay.note && <div><span>Concepto</span><span>{pay.note}</span></div>}
        {pay.balance_after !== null && (
          <div>
            <span>{inFavor ? 'Saldo a favor del cliente luego de este pago' : 'Saldo de la cuenta luego de este pago'}</span>
            <span><b>{money(Math.abs(pay.balance_after))}</b></span>
          </div>
        )}
      </div>
      {pay.voided
        ? <div className="stamp" style={{ color: '#B91C1C' }}>ANULADO · {pay.voided.reason}</div>
        : <div className="stamp" style={{ color: '#0B7A4A' }}>PAGO RECIBIDO</div>}
      <p className="fine">{docFooter(biz)}</p>
    </div>
  )
}
