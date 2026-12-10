import { useState } from 'react'
import { friendlyError } from '@/lib/errors'
import { newKey } from '@/lib/idempotency'
import { formatMoney, fromCents, parseMoney, toCents } from '@/lib/money'
import { Modal } from '@/ui/Modal'
import { useToast } from '@/ui/Toast'
import { useRefreshClients } from '../clients/hooks'
import { METHOD_LABEL, registerPayment, type PayMethod } from './api'

/** Cobrarle al cliente. El pago cubre primero lo más viejo; si paga de más queda saldo a favor. */
export function PaymentModal({ clientId, clientName, balance, onClose }: { clientId: string; clientName: string; balance: number; onClose: () => void }) {
  const toast = useToast()
  const refresh = useRefreshClients()
  const debt = Math.max(toCents(balance), 0)
  const [text, setText] = useState('')
  const [method, setMethod] = useState<PayMethod>('efectivo')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [key] = useState(newKey)

  const amount = parseMoney(text)
  const valid = amount !== null && amount > 0
  const after = valid ? toCents(balance) - amount : null
  const set = (cents: number) => setText(String(fromCents(cents)).replace('.', ','))

  const save = async () => {
    if (!valid) return
    setBusy(true)
    try {
      const r = await registerPayment(key, clientId, fromCents(amount), method, note)
      refresh()
      toast(`Pago registrado · recibo ${r.number}${r.in_favor > 0 ? ` · queda a favor ${formatMoney(toCents(r.in_favor))}` : ''}`)
      onClose()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open onClose={onClose} size="sm" title="Registrar pago" sub={clientName}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={!valid || busy} onClick={() => void save()}>{busy ? 'Guardando…' : 'Registrar pago'}</button></>}
    >
      <div className="sumrow"><span>Debe hoy</span><b className="num">{formatMoney(toCents(balance))}</b></div>
      <label className="f" htmlFor="pay-amount">¿Cuánto paga?</label>
      <input id="pay-amount" className="input" inputMode="decimal" placeholder="$ 0" value={text} onChange={(e) => setText(e.target.value)} data-autofocus
        onKeyDown={(e) => { if (e.key === 'Enter') void save() }} />
      {debt > 0 && (
        <div className="row" style={{ marginTop: 8, gap: 6 }}>
          <button type="button" className="chip" onClick={() => set(debt)}>Todo ({formatMoney(debt)})</button>
          <button type="button" className="chip" onClick={() => set(Math.round(debt / 2 / 100) * 100)}>La mitad</button>
        </div>
      )}
      <label className="f">¿Cómo pagó?</label>
      <div className="seg full" role="group" aria-label="Forma de pago">
        {(['efectivo', 'transferencia'] as const).map((m) => <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}>{METHOD_LABEL[m]}</button>)}
      </div>
      <label className="f" htmlFor="pay-note">Nota (opcional)</label>
      <input id="pay-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: cheque, pago de la factura 123" />
      {after !== null && (
        <p className="hint" style={{ marginTop: 12, color: after < 0 ? 'var(--warn)' : 'var(--muted)' }}>
          {after < 0 ? `Paga de más: le queda ${formatMoney(-after)} a favor.` : after === 0 ? 'Con este pago queda al día.' : `Después del pago debe ${formatMoney(after)}.`}
          {debt > 0 && ' Se descuenta primero de lo más viejo.'}
        </p>
      )}
    </Modal>
  )
}
