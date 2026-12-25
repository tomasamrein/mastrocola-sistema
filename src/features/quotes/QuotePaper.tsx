import { formatCuit } from '@/domain/clients'
import { formatMoney, toCents } from '@/lib/money'
import type { Business } from '../stock/api'
import { docFooter } from '../stock/api'
import { PaperHead } from '../sales/RemitoPaper'
import { QUOTE_STATUS_LABEL, type QuoteDoc } from './api'

const money = (pesos: number) => formatMoney(toCents(pesos))
const dmy = (iso: string) => iso.split('-').reverse().join('/')
const COLOR = { open: '#2F5BEA', expired: '#B42318', converted: '#0B7A4A' } as const

/** Presupuesto en papel. Los importes son los que se presupuestaron: no cambian si después cambia el precio de lista. */
export function QuotePaper({ quote, biz }: { quote: QuoteDoc; biz: Business | undefined }) {
  const c = quote.client
  const discount = quote.subtotal - quote.total
  return (
    <div className="paper">
      <PaperHead biz={biz} kind="Presupuesto" number={quote.number} at={quote.at} />
      <div className="cli">
        <div><b>{c ? c.name : 'Cliente de mostrador'}</b>{c && <><br />{[c.city, c.cuit ? `CUIT ${formatCuit(c.cuit)}` : ''].filter(Boolean).join(' · ')}</>}</div>
        <div>{c?.phone ? `Tel. ${c.phone}` : ''}<br />Válido hasta {dmy(quote.valid_until)}</div>
      </div>
      <table>
        <thead><tr><th>Código</th><th>Descripción</th><th className="r">Cant.</th><th className="r">P. unit.</th><th className="r">Subtotal</th></tr></thead>
        <tbody>
          {quote.items.map((i, k) => (
            <tr key={k}>
              <td style={{ fontFamily: 'var(--mono)' }}>{i.code ?? '—'}</td>
              <td>{i.name}{i.brand && <><br /><span style={{ color: 'var(--paper-muted)', fontSize: 11 }}>{i.brand}</span></>}</td>
              <td className="r">{i.qty}</td><td className="r">{money(i.unit_price)}</td><td className="r">{formatMoney(toCents(i.unit_price) * i.qty)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="tots">
        {discount > 0 && <><div><span>Subtotal</span><span>{money(quote.subtotal)}</span></div><div><span>Descuento {quote.discount_pct}%</span><span>-{money(discount)}</span></div></>}
        <div className="g"><span>TOTAL</span><span>{money(quote.total)}</span></div>
      </div>
      <div className="stamp" style={{ color: COLOR[quote.status] }}>
        {quote.status === 'converted' ? `CONVERTIDO EN VENTA${quote.sale ? ` · REMITO ${quote.sale.number}` : ''}` : quote.status === 'expired' ? 'VENCIDO' : 'PRESUPUESTO ABIERTO'}
      </div>
      <p className="fine">Precios sujetos a variación. {docFooter(biz)} {QUOTE_STATUS_LABEL[quote.status]}.</p>
    </div>
  )
}
