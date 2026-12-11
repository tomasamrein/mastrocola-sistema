import { useState } from 'react'
import { clampReturn, pickedUnits, refundTotal, returnableQty, type ReturnableItem } from '@/domain/returns'
import { friendlyError } from '@/lib/errors'
import { newKey } from '@/lib/idempotency'
import { formatMoney, toCents } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { usePrint } from '@/ui/Print'
import { useToast } from '@/ui/Toast'
import { useRefreshClients } from '../clients/hooks'
import { METHOD_LABEL, type PayMethod, type SaleDoc } from '../sales/api'
import { useBusiness, useRefreshStock } from '../stock/hooks'
import { createReturn, type ReturnResult } from './api'
import { useRefreshReturns, useReturn } from './hooks'
import { ReturnPaper } from './ReturnPaper'

const REASONS = ['El repuesto no era el que necesitaba', 'Producto equivocado', 'Falla de fábrica', 'Error al armar la venta', 'Otro'] as const

/** Elegir qué se devuelve de un remito. Repone el stock y baja la cuenta del cliente (o sale como reintegro si fue contado). */
export function ReturnModal({ sale, onClose, onDone }: { sale: SaleDoc; onClose: () => void; onDone: (r: ReturnResult) => void }) {
  const toast = useToast()
  const refreshStock = useRefreshStock()
  const refreshClients = useRefreshClients()
  const refreshReturns = useRefreshReturns()
  const items: ReturnableItem[] = sale.items.map((i) => ({ saleItemId: i.sale_item_id, name: i.name, price: toCents(i.unit_price), sold: i.qty, returned: i.returned }))
  const [picked, setPicked] = useState<Record<number, number>>({})
  const [reason, setReason] = useState<string>(REASONS[0])
  const [other, setOther] = useState('')
  const [method, setMethod] = useState<PayMethod>(sale.payment_method ?? 'efectivo')
  const [busy, setBusy] = useState(false)
  const [key] = useState(newKey)

  const onAccount = sale.payment_type === 'cuenta'
  const prevTotal = toCents(sale.returns.reduce((s, r) => s + r.total, 0))
  const total = refundTotal(items, picked, sale.discount_pct, prevTotal)
  const units = pickedUnits(items, picked)
  const finalReason = reason === 'Otro' ? other.trim() : reason
  const valid = units > 0 && finalReason.length > 0

  const set = (i: ReturnableItem, v: number) => setPicked((p) => ({ ...p, [i.saleItemId]: clampReturn(i, v) }))

  async function confirm() {
    if (!valid) return
    setBusy(true)
    try {
      const r = await createReturn(key, sale.id,
        items.map((i) => ({ sale_item_id: i.saleItemId, qty: clampReturn(i, picked[i.saleItemId] ?? 0) })).filter((x) => x.qty > 0),
        finalReason, onAccount ? null : method)
      refreshStock(); refreshClients(); refreshReturns()
      onDone(r)
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open onClose={onClose} size="lg" title={`Devolución sobre el remito ${sale.number}`} sub="Elegí cuántas unidades vuelven. Se valoran al precio y descuento de la venta."
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={!valid || busy} onClick={() => void confirm()}><Icon name="check" />{busy ? 'Registrando…' : 'Registrar devolución'}</button></>}
    >
      <div className="tbl-wrap">
        <table className="tbl">
          <thead><tr><th>Repuesto</th><th className="r hs">Vendidos</th><th className="r hs">Ya devueltos</th><th className="r">Devuelve</th></tr></thead>
          <tbody>
            {items.map((i) => {
              const max = returnableQty(i)
              return (
                <tr key={i.saleItemId}>
                  <td><span className="pname">{i.name}</span><span className="psub">{formatMoney(i.price)} c/u</span></td>
                  <td className="r num hs">{i.sold}</td><td className="r num hs">{i.returned || '—'}</td>
                  <td className="r">
                    {max === 0 ? <span className="muted">Ya devuelto</span> : (
                      <div className="qty">
                        <button type="button" onClick={() => set(i, (picked[i.saleItemId] ?? 0) - 1)} aria-label={`Devolver uno menos de ${i.name}`}>−</button>
                        <input type="number" min={0} max={max} value={picked[i.saleItemId] ?? 0} aria-label={`Unidades a devolver de ${i.name}`} onChange={(e) => set(i, Number(e.target.value))} />
                        <button type="button" onClick={() => set(i, (picked[i.saleItemId] ?? 0) + 1)} aria-label={`Devolver uno más de ${i.name}`}>+</button>
                      </div>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <label className="f" htmlFor="rr">Motivo</label>
      <select id="rr" className="input" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select>
      {reason === 'Otro' && <input className="input" style={{ marginTop: 8 }} value={other} onChange={(e) => setOther(e.target.value)} placeholder="Contanos qué pasó" aria-label="Otro motivo" />}

      {!onAccount && (
        <>
          <label className="f">Cómo se devuelve la plata</label>
          <div className="seg full" role="group" aria-label="Reintegro">
            {(['efectivo', 'transferencia'] as const).map((m) => <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}>{METHOD_LABEL[m]}</button>)}
          </div>
        </>
      )}

      <div className="total" style={{ marginTop: 14 }}><span>{onAccount ? 'Baja de la cuenta corriente' : 'A devolver al cliente'}</span><b className="num">{formatMoney(Math.max(total, 0))}</b></div>
      <p className="hint">{units > 0 ? `${units} ${units === 1 ? 'unidad vuelve' : 'unidades vuelven'} al stock.` : 'Elegí al menos una unidad.'}</p>
    </Modal>
  )
}

/** Una devolución ya emitida, para verla o reimprimirla. */
export function ReturnViewModal({ id, onClose, justSaved = false }: { id: string; onClose: () => void; justSaved?: boolean }) {
  const { data: doc, isLoading } = useReturn(id)
  const { data: biz } = useBusiness()
  const print = usePrint()
  return (
    <Modal
      open onClose={onClose} size="lg" title={doc ? `Devolución ${doc.number}` : 'Devolución'} sub={doc ? formatMoney(toCents(doc.total)) : undefined}
      footer={<><button className="btn" onClick={onClose}>Cerrar</button><button className="btn primary" disabled={!doc} onClick={() => doc && print(<ReturnPaper doc={doc} biz={biz} />)}><Icon name="print" />Imprimir</button></>}
    >
      {justSaved && doc && <div className="okbar"><Icon name="check" /><span>Devolución {doc.number} registrada · el stock ya se repuso{doc.refund_type === 'cuenta' ? ' · se descontó de la cuenta corriente' : ` · reintegro en ${METHOD_LABEL[doc.refund_method!].toLowerCase()}`}</span></div>}
      {isLoading ? <div className="empty">Cargando…</div> : doc ? <ReturnPaper doc={doc} biz={biz} /> : <div className="empty">No encontramos la devolución.</div>}
    </Modal>
  )
}
