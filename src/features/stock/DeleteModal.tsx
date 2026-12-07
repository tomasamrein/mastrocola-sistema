import { useState } from 'react'
import { friendlyError } from '@/lib/errors'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { useToast } from '@/ui/Toast'
import { deleteProducts } from './api'
import { useRefreshStock } from './hooks'

interface Props {
  open: boolean
  onClose: () => void
  /** productos a eliminar */
  items: { id: string; name: string }[]
  onDone: () => void
}

export function DeleteModal({ open, onClose, items, onDone }: Props) {
  const toast = useToast()
  const refresh = useRefreshStock()
  const [busy, setBusy] = useState(false)
  const n = items.length

  async function run() {
    setBusy(true)
    try {
      const r = await deleteProducts(items.map((i) => i.id))
      const parts = []
      if (r.deleted) parts.push(`${r.deleted} eliminado${r.deleted === 1 ? '' : 's'}`)
      if (r.archived) parts.push(`${r.archived} archivado${r.archived === 1 ? '' : 's'} (tenían historial)`)
      toast(parts.join(' · ') || 'No había nada para eliminar')
      refresh()
      onDone()
      onClose()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={() => { if (!busy) onClose() }} title={n === 1 ? 'Eliminar producto' : `Eliminar ${n} productos`}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={busy} data-autofocus>Cancelar</button>
          <button className="btn danger" onClick={() => void run()} disabled={busy || !n}>{busy ? 'Eliminando…' : 'Sí, eliminar'}</button>
        </>
      }>
      <p>{n === 1 ? <>Vas a eliminar <b>{items[0]?.name}</b>.</> : <>Vas a eliminar <b>{n} productos</b>.</>}</p>
      <div className="callout info" style={{ marginTop: 12 }}>
        <Icon name="alert" />
        <div>Los productos que nunca se contaron ni se movieron se borran del todo. Los que ya tienen historial (conteos, ingresos o ventas) se archivan: dejan de aparecer en la lista, pero su historial se conserva.</div>
      </div>
    </Modal>
  )
}
