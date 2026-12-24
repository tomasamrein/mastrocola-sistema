import { useState } from 'react'
import { friendlyError } from '@/lib/errors'
import { newKey } from '@/lib/idempotency'
import { formatMoney, toCents } from '@/lib/money'
import { formatShortDateTime } from '@/lib/dates'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { usePrint } from '@/ui/Print'
import { useToast } from '@/ui/Toast'
import { useRefreshClients } from '../clients/hooks'
import { useBusiness } from '../stock/hooks'
import { useRefreshReturns } from '../returns/hooks'
import { METHOD_LABEL, voidPayment } from './api'
import { usePayment } from './hooks'
import { ReceiptPaper } from './ReceiptPaper'
import { paymentMessage } from '@/domain/doc-messages'
import { WhatsAppButton } from '@/ui/WhatsAppButton'

/** Un pago ya registrado. Se puede anular con un motivo: deja de contar en la cuenta, pero queda en el historial. */
export function PaymentViewModal({ id, onClose }: { id: string; onClose: () => void }) {
  const toast = useToast()
  const refreshClients = useRefreshClients()
  const refreshReturns = useRefreshReturns()
  const { data: p, isLoading } = usePayment(id)
  const { data: biz } = useBusiness()
  const print = usePrint()
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [key] = useState(newKey)

  async function confirm() {
    if (!reason.trim()) return
    setBusy(true)
    try {
      const r = await voidPayment(key, id, reason.trim())
      refreshClients(); refreshReturns()
      toast(`Pago ${r.number} anulado. Saldo: ${formatMoney(toCents(r.balance_after))}`)
      onClose()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open onClose={onClose} size="sm" title={p ? `Pago · recibo ${p.number}` : 'Pago'} sub={p ? formatMoney(toCents(p.amount)) : undefined}
      footer={asking
        ? <><button className="btn" onClick={() => setAsking(false)}>Volver</button><button className="btn primary" disabled={!reason.trim() || busy} onClick={() => void confirm()}>{busy ? 'Anulando…' : 'Anular pago'}</button></>
        : <><button className="btn" onClick={onClose}>Cerrar</button>{p && !p.voided && <button className="btn" onClick={() => setAsking(true)}>Anular pago…</button>}{p && !p.voided && <WhatsAppButton phone={p.client.phone} text={paymentMessage(biz?.name ?? 'MAS Repuestos', p)} />}{p && <button className="btn primary" onClick={() => print(<ReceiptPaper pay={p} biz={biz} />)}><Icon name="print" />Imprimir recibo</button>}</>}
    >
      {isLoading ? <div className="empty">Cargando…</div> : !p ? <div className="empty">No encontramos el pago.</div> : (
        <>
          <div className="sumrow"><span>Cliente</span><b>{p.client.name}</b></div>
          <div className="sumrow"><span>Fecha</span><span>{formatShortDateTime(p.at)}</span></div>
          <div className="sumrow"><span>Cobrado en</span><span>{METHOD_LABEL[p.method]}</span></div>
          {p.note && <div className="sumrow"><span>Nota</span><span>{p.note}</span></div>}
          {p.voided && <div className="callout bad" style={{ marginTop: 12 }}><Icon name="alert" /><div><b>Pago anulado</b> el {formatShortDateTime(p.voided.at)}.<br />Motivo: {p.voided.reason}. La deuda volvió a la cuenta del cliente.</div></div>}
          {asking && (
            <>
              <div className="callout warn" style={{ margin: '12px 0 8px' }}><Icon name="alert" /><div>Al anularlo, el pago deja de contar y la deuda vuelve a la cuenta de <b>{p.client.name}</b>. No se puede deshacer.</div></div>
              <label className="f" htmlFor="vr">Motivo de la anulación</label>
              <input id="vr" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ej.: se cargó dos veces" data-autofocus />
            </>
          )}
        </>
      )}
    </Modal>
  )
}
