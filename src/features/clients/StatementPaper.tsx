import { formatCuit } from '@/domain/clients'
import { formatMoney, toCents } from '@/lib/money'
import { PaperHead } from '../sales/RemitoPaper'
import type { Business } from '../stock/api'
import { docFooter } from '../stock/api'
import type { StatementDoc } from './api'

const money = (pesos: number) => formatMoney(toCents(pesos))
const dm = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' })

/** Resumen de cuenta en papel. Sin número = borrador (vista previa). */
export function StatementPaper({ doc, biz }: { doc: StatementDoc; biz: Business | undefined }) {
  const c = doc.client
  const b = doc.buckets
  const tramos: [string, number][] = [['0 a 15 días', b.d0_15], ['16 a 30 días', b.d16_30], ['31 a 60 días', b.d31_60], ['Más de 60 días', b.d60_plus]]
  return (
    <div className="paper">
      <PaperHead biz={biz} kind="Resumen de cuenta" number={doc.number ?? 'Borrador'} at={doc.at ?? new Date().toISOString()} />
      <div className="cli">
        <div><b>{c.name}</b><br />{[c.city, c.cuit ? `CUIT ${formatCuit(c.cuit)}` : ''].filter(Boolean).join(' · ')}</div>
        <div>{c.phone ? `Tel. ${c.phone}` : ''}<br />Últimos 60 días</div>
      </div>
      <table>
        <thead><tr><th>Fecha</th><th>Detalle</th><th className="r">Debe</th><th className="r">Haber</th><th className="r">Saldo</th></tr></thead>
        <tbody>
          {doc.previous_balance !== 0 && <tr><td /><td><i>Saldo anterior</i></td><td /><td /><td className="r">{money(doc.previous_balance)}</td></tr>}
          {doc.rows.map((r, i) => (
            <tr key={i}>
              <td>{dm(r.at)}</td><td>{r.description}</td>
              <td className="r">{r.debit ? money(r.debit) : ''}</td><td className="r">{r.credit ? money(r.credit) : ''}</td><td className="r">{money(r.balance)}</td>
            </tr>
          ))}
          {doc.rows.length === 0 && <tr><td colSpan={5}>Sin movimientos en los últimos 60 días.</td></tr>}
        </tbody>
      </table>
      <div className="tots">
        <div className="g"><span>{doc.balance < 0 ? 'SALDO A FAVOR DEL CLIENTE' : 'SALDO A LA FECHA'}</span><span>{money(Math.abs(doc.balance))}</span></div>
      </div>
      {doc.balance > 0 && (
        <table style={{ marginTop: 14 }}>
          <thead><tr>{tramos.map(([l]) => <th key={l} className="r">{l}</th>)}</tr></thead>
          <tbody><tr>{tramos.map(([l, v]) => <td key={l} className="r">{money(v)}</td>)}</tr></tbody>
        </table>
      )}
      <p className="fine">Antigüedad de la deuda calculada pagando primero lo más viejo. {docFooter(biz)}</p>
    </div>
  )
}
