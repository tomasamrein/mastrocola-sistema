import { formatCuit } from '@/domain/clients'
import { formatShortDateTime } from '@/lib/dates'
import { formatMoney, toCents } from '@/lib/money'
import type { Business } from '../stock/api'
import { docFooter } from '../stock/api'
import { METHOD_LABEL, type SaleDoc } from './api'

const money = (pesos: number) => formatMoney(toCents(pesos))
const long = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' })

export function PaperHead({ biz, kind, number, at }: { biz: Business | undefined; kind: string; number: string; at: string }) {
  const name = biz?.name ?? 'MAS Repuestos'
  const lines = [[biz?.address, biz?.phone].filter(Boolean).join(' · '), [biz?.cuit ? `CUIT ${formatCuit(biz.cuit)}` : '', biz?.tax_condition].filter(Boolean).join(' · ')].filter(Boolean)
  return (
    <div className="hd">
      <div className="lg"><div className="mk">{name[0]}</div><div><h3>{name}</h3>{lines.length > 0 && <div className="biz">{lines.map((l, i) => <span key={i}>{i > 0 && <br />}{l}</span>)}</div>}</div></div>
      <div className="meta"><b>{kind.toUpperCase()}</b><br />N.º {number}<br />{long(at)} · {formatShortDateTime(at).split(' ')[1]}</div>
    </div>
  )
}

/** Remito en papel. Los importes salen del snapshot guardado: nunca del precio actual del producto. */
export function RemitoPaper({ sale, biz }: { sale: SaleDoc; biz: Business | undefined }) {
  const c = sale.client
  const discount = sale.subtotal - sale.total
  const onAccount = sale.payment_type === 'cuenta'
  return (
    <div className="paper">
      <PaperHead biz={biz} kind="Remito" number={sale.number} at={sale.at} />
      <div className="cli">
        <div><b>{c ? c.name : 'Cliente de mostrador'}</b>{c && <><br />{[c.city, c.cuit ? `CUIT ${formatCuit(c.cuit)}` : ''].filter(Boolean).join(' · ')}</>}</div>
        <div>{c?.phone ? `Tel. ${c.phone}` : ''}<br />{onAccount ? 'Condición: cuenta corriente' : `Condición: contado · ${METHOD_LABEL[sale.payment_method!]}`}</div>
      </div>
      <table>
        <thead><tr><th>Código</th><th>Descripción</th><th className="r">Cant.</th><th className="r">P. unit.</th><th className="r">Subtotal</th></tr></thead>
        <tbody>
          {sale.items.map((i, k) => (
            <tr key={k}>
              <td style={{ fontFamily: 'var(--mono)' }}>{i.code ?? '—'}</td>
              <td>{i.name}{i.brand && <><br /><span style={{ color: 'var(--paper-muted)', fontSize: 11 }}>{i.brand}</span></>}</td>
              <td className="r">{i.qty}</td><td className="r">{money(i.unit_price)}</td><td className="r">{formatMoney(toCents(i.unit_price) * i.qty)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="tots">
        {discount > 0 && <><div><span>Subtotal</span><span>{money(sale.subtotal)}</span></div><div><span>Descuento {sale.discount_pct}%</span><span>-{money(discount)}</span></div></>}
        <div className="g"><span>TOTAL</span><span>{money(sale.total)}</span></div>
        {onAccount && sale.balance_after !== null && <div><span>Saldo de la cuenta luego de esta venta</span><span><b>{money(sale.balance_after)}</b></span></div>}
      </div>
      <div className="stamp" style={{ color: onAccount ? '#B45309' : '#0B7A4A' }}>{onAccount ? 'A CUENTA CORRIENTE' : `PAGADO · ${METHOD_LABEL[sale.payment_method!].toUpperCase()}`}</div>
      <p className="fine">{docFooter(biz)}</p>
    </div>
  )
}
