import { useState } from 'react'
import { useDebounced } from '@/lib/useDebounced'
import { formatMoney, toCents } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import type { ClientRow } from '../clients/api'
import { useClients } from '../clients/hooks'

/** Elegir el cliente de la venta, con buscador. `null` = mostrador (sin cuenta); `counter={false}` lo oculta. */
export function ClientPickModal({ onPick, onClose, sub = 'Para vender a cuenta corriente hace falta un cliente.', counter = true }: {
  onPick: (c: ClientRow | null) => void; onClose: () => void; sub?: string; counter?: boolean
}) {
  const [q, setQ] = useState('')
  const dq = useDebounced(q, 200)
  const { data, isLoading } = useClients(dq, 'all')
  const rows = data?.pages.flatMap((p) => p.rows) ?? []
  return (
    <Modal open onClose={onClose} size="sm" title="Elegir cliente" sub={sub}>
      <div className="sfield" style={{ marginBottom: 10 }}>
        <Icon name="search" />
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, localidad o CUIT" aria-label="Buscar cliente" />
      </div>
      <div className="list" style={{ maxHeight: 360, overflowY: 'auto' }}>
        {counter && (
          <div className="li click" role="button" tabIndex={0} onClick={() => onPick(null)} onKeyDown={(e) => { if (e.key === 'Enter') onPick(null) }}>
            <div className="t"><b>Mostrador (sin cuenta)</b><span>Se cobra en el momento</span></div>
          </div>
        )}
        {isLoading ? <div className="empty">Cargando…</div> : rows.map((c) => (
          <div key={c.id} className="li click" role="button" tabIndex={0} onClick={() => onPick(c)} onKeyDown={(e) => { if (e.key === 'Enter') onPick(c) }}>
            <div className="t"><b>{c.name}</b><span>{c.city ?? 'Sin localidad'}</span></div>
            <b className="num" style={{ color: c.balance > 0 ? 'var(--ink)' : 'var(--muted)' }}>{c.balance > 0 ? `debe ${formatMoney(toCents(c.balance))}` : 'Al día'}</b>
          </div>
        ))}
        {!isLoading && rows.length === 0 && <div className="empty">No encontramos clientes con ese nombre.</div>}
      </div>
    </Modal>
  )
}
