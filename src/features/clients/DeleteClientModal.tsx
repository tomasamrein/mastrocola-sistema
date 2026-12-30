import { useState } from 'react'
import { friendlyError } from '@/lib/errors'
import { formatMoney } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { useToast } from '@/ui/Toast'
import { deleteClient, type Client } from './api'
import { useRefreshClients } from './hooks'

interface Props {
  client: Client
  /** saldo en centavos: positivo = debe, negativo = a favor */
  balance: number
  onClose: () => void
  onDone: () => void
}

/** Sin historial se borra; con historial se archiva y se puede restaurar. */
export function DeleteClientModal({ client, balance, onClose, onDone }: Props) {
  const toast = useToast()
  const refresh = useRefreshClients()
  const [busy, setBusy] = useState(false)

  async function run() {
    setBusy(true)
    try {
      const r = await deleteClient(client.id, balance !== 0)
      toast(r.result === 'deleted' ? `Eliminamos a ${client.name}` : `Archivamos a ${client.name} (tenía historial)`)
      onDone()
      onClose()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      refresh()
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={() => { if (!busy) onClose() }} title="Eliminar cliente"
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={busy} data-autofocus>Cancelar</button>
          <button className="btn danger" onClick={() => void run()} disabled={busy}>{busy ? 'Eliminando…' : 'Sí, eliminar'}</button>
        </>
      }>
      <p>Vas a eliminar a <b>{client.name}</b>.</p>
      {balance > 0 && (
        <div className="callout warn" style={{ marginTop: 12 }}>
          <Icon name="alert" />
          <div><b>Todavía te debe {formatMoney(balance)}.</b> Si lo eliminás, esa deuda deja de sumar en Inicio y en Métricas. Queda guardada en “Archivados”, y ahí podés registrarle un pago.</div>
        </div>
      )}
      {balance < 0 && (
        <div className="callout warn" style={{ marginTop: 12 }}>
          <Icon name="alert" />
          <div><b>Tiene {formatMoney(-balance)} a favor.</b> Ese saldo queda guardado en “Archivados”.</div>
        </div>
      )}
      <div className="callout info" style={{ marginTop: 12 }}>
        <Icon name="alert" />
        <div>Si nunca tuvo movimientos, se borra del todo. Si tiene historial (ventas, pagos, presupuestos, resúmenes o saldo inicial), se archiva: deja de aparecer en la lista, pero su cuenta corriente se conserva y lo podés restaurar.</div>
      </div>
    </Modal>
  )
}
