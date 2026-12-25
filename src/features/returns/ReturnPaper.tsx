import { formatCuit } from '@/domain/clients'
import { formatMoney, toCents } from '@/lib/money'
import { METHOD_LABEL } from '../sales/api'
import { PaperHead } from '../sales/RemitoPaper'
import type { Business } from '../stock/api'
import { docFooter } from '../stock/api'
import type { ReturnDoc } from './api'

const money = (pesos: number) => formatMoney(toCents(pesos))

/** Devolución en papel: documento propio, con el precio y descuento del remito original. */
export function ReturnPaper({ doc, biz }: { doc: ReturnDoc; biz: Business | undefined }) {
  const c = doc.client
  const discount = doc.subtotal - doc.total
  const onAccount = doc.refund_type === 'cuenta'
  return (
    <div className="paper">
      <PaperHead biz={biz} kind="Devolución" number={doc.number} at={doc.at} />
      <div className="cli">
        <div><b>{c ? c.name : 'Cliente de mostrador'}</b>{c && <><br />{[c.city, c.cuit ? `CUIT ${formatCuit(c.cuit)}` : ''].filter(Boolean).join(' · ')}</>}</div>
        <div>Sobre el remito {doc.sale.number}<br />Motivo: {doc.reason}</div>
      </div>
      <table>
        <thead><tr><th>Código</th><th>Descripción</th><th className="r">Cant.</th><th className="r">P. unit.</th><th className="r">Subtotal</th></tr></thead>
        <tbody>
          {doc.items.map((i, k) => (
            <tr key={k}>
              <td style={{ fontFamily: 'var(--mono)' }}>{i.code ?? '—'}</td><td>{i.name}</td>
              <td className="r">{i.qty}</td><td className="r">{money(i.unit_price)}</td><td className="r">{formatMoney(toCents(i.unit_price) * i.qty)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="tots">
        {doc.discount_pct > 0 && <div><span>Descuento del remito {doc.discount_pct}% (sobre lo acumulado)</span><span>-{money(Math.max(discount, 0))}</span></div>}
        <div className="g"><span>TOTAL DEVUELTO</span><span>{money(doc.total)}</span></div>
        {onAccount && doc.balance_after !== null && <div><span>Saldo de la cuenta luego de esta devolución</span><span><b>{money(doc.balance_after)}</b></span></div>}
      </div>
      <div className="stamp" style={{ color: '#2F5BEA' }}>{onAccount ? 'ACREDITADO EN CUENTA CORRIENTE' : `REINTEGRO · ${METHOD_LABEL[doc.refund_method!].toUpperCase()}`}</div>
      <p className="fine">Los repuestos volvieron al stock. {docFooter(biz)}</p>
    </div>
  )
}
