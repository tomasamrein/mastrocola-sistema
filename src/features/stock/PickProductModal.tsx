import { useEffect, useState } from 'react'
import { friendlyError } from '@/lib/errors'
import { formatMoney, toCents } from '@/lib/money'
import { useDebounced } from '@/lib/useDebounced'
import { Modal } from '@/ui/Modal'
import { searchProducts, type ProductRow } from './api'

interface Props {
  open: boolean
  onClose: () => void
  onPick: (p: ProductRow) => void
  /** código de barras escaneado que todavía no pertenece a ningún producto */
  barcode: string | null
  initialQuery: string
  /** si el producto no está en ninguna lista: crearlo a mano (queda "Sin proveedor") */
  onCreate?: (typed: string) => void
}

export function PickProductModal({ open, onClose, onPick, barcode, initialQuery, onCreate }: Props) {
  const [q, setQ] = useState(initialQuery)
  const dq = useDebounced(q, 200)
  const [rows, setRows] = useState<ProductRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { if (open) setQ(initialQuery) }, [open, initialQuery])

  useEffect(() => {
    if (!open) return
    let alive = true
    setLoading(true)
    searchProducts({ q: dq, status: 'all', shelf: '', supplier: '', dictionary: '', sort: 'name', dir: 'asc' }, 0, 25)
      .then((r) => { if (alive) { setRows(r.rows); setError('') } })
      .catch((e) => { if (alive) setError(friendlyError(e)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [open, dq])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={barcode ? 'Este código no está cargado' : 'Elegí el producto'}
      sub={barcode ? <>Código <span className="mono">{barcode}</span>. Buscá a qué repuesto pertenece y queda guardado para siempre.</> : 'Hay más de uno parecido o ninguno exacto.'}
    >
      <input className="input" data-autofocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscá por nombre, marca o estantería" aria-label="Buscar producto" autoComplete="off" />
      {error && <p className="err" role="alert">{error}</p>}
      {onCreate && (
        <div className="callout info" style={{ marginTop: 12 }}>
          <div style={{ flex: 1 }}><b>¿No está en ninguna lista de proveedor?</b><br />Cargalo a mano como producto nuevo, “Sin proveedor”, con nombre, precio y cantidad.</div>
          <button className="btn primary" onClick={() => onCreate(q.trim())}>Crear producto nuevo</button>
        </div>
      )}
      <div className="list" style={{ marginTop: 12 }}>
        {rows.map((p) => {
          const blocked = !!barcode && !!p.ean
          return (
            <div key={p.id} className={`li ${blocked ? '' : 'click'}`} role="button" tabIndex={blocked ? -1 : 0} aria-disabled={blocked}
              style={blocked ? { opacity: 0.5 } : undefined}
              onClick={() => { if (!blocked) onPick(p) }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !blocked) onPick(p) }}>
              <div className="t">
                <b>{p.name}</b>
                <span>{p.brand ?? 'Sin marca'} · {p.code ?? p.internal_ref ?? 'sin código'}{p.supplier ? ` · ${p.supplier}` : ''}{p.shelf ? ` · Est. ${p.shelf}` : ''} · {formatMoney(toCents(p.price))}</span>
              </div>
              <span className={`badge ${p.ean ? 'b-ok' : 'b-mute'}`}>{p.ean ? 'Ya tiene código' : 'Sin código'}</span>
            </div>
          )
        })}
        {!rows.length && !loading && <div className="empty">No encontramos productos con esa búsqueda.</div>}
      </div>
      <p className="hint">Los productos que ya tienen código de barras no se pueden elegir: cada producto guarda un solo código.</p>
    </Modal>
  )
}
