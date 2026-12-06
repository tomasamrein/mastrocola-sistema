import { useEffect, useMemo, useState } from 'react'
import { friendlyError } from '@/lib/errors'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { usePrint } from '@/ui/Print'
import { searchProducts, type StockFilters } from './api'
import { Label, type LabelProduct } from './Label'

const BATCH = 300

interface Props {
  open: boolean
  onClose: () => void
  /** productos elegidos a mano; si no hay, se cargan todos los de la lista filtrada */
  selected: LabelProduct[]
  filters: StockFilters
}

export function LabelsModal({ open, onClose, selected, filters }: Props) {
  const print = usePrint()
  const [all, setAll] = useState<LabelProduct[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [showPrice, setShowPrice] = useState(true)
  const [batch, setBatch] = useState(0)

  useEffect(() => {
    if (!open) return
    setBatch(0)
    setError('')
    if (selected.length) { setAll(selected); return }
    let alive = true
    setLoading(true)
    ;(async () => {
      try {
        const acc: LabelProduct[] = []
        let offset = 0
        for (;;) {
          const page = await searchProducts({ ...filters, sort: 'code', dir: 'asc' }, offset, 500)
          acc.push(...page.rows)
          offset += page.rows.length
          if (!page.rows.length || offset >= page.total || offset >= 5000) break
        }
        if (alive) setAll(acc)
      } catch (e) {
        if (alive) setError(friendlyError(e))
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [open, selected, filters])

  const batches = Math.ceil(all.length / BATCH)
  const current = useMemo(() => all.slice(batch * BATCH, (batch + 1) * BATCH), [all, batch])

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Etiquetas${all.length ? ` (${all.length})` : ''}`}
      sub={selected.length ? 'Los productos que elegiste' : 'Los productos de la lista actual'}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cerrar</button>
          <button
            className="btn primary"
            disabled={!current.length}
            onClick={() => print(<div className="labels">{current.map((p) => <Label key={p.code} p={p} showPrice={showPrice} />)}</div>)}
          >
            <Icon name="print" />Imprimir{batches > 1 ? ` ${batch * BATCH + 1}–${batch * BATCH + current.length}` : ''}
          </button>
        </>
      }
    >
      {error && <div className="callout bad"><Icon name="alert" /><div>{error}</div></div>}
      {loading && <p className="muted">Preparando etiquetas…</p>}
      {!loading && !all.length && !error && <div className="empty"><b>No hay productos para etiquetar</b>Elegí productos en la lista o cargá la planilla.</div>}
      {all.length > 0 && (
        <>
          <div className="row" style={{ marginBottom: 12 }}>
            <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />Mostrar el precio en la etiqueta</label>
            {batches > 1 && (
              <select className="input" style={{ width: 'auto' }} value={batch} onChange={(e) => setBatch(Number(e.target.value))} aria-label="Tanda a imprimir">
                {Array.from({ length: batches }, (_, i) => (
                  <option key={i} value={i}>Tanda {i + 1} de {batches} ({i * BATCH + 1}–{Math.min((i + 1) * BATCH, all.length)})</option>
                ))}
              </select>
            )}
          </div>
          <div className="labels">{current.slice(0, 8).map((p) => <Label key={p.code} p={p} showPrice={showPrice} />)}</div>
          {current.length > 8 && <p className="hint">Vista previa de las primeras 8 etiquetas. Se imprimen las {current.length} de esta tanda.</p>}
          <p className="hint">El tamaño de la etiqueta se ajusta cuando esté definida la impresora. Probá primero con una hoja común.</p>
        </>
      )}
    </Modal>
  )
}
