import { useEffect, useMemo, useState } from 'react'
import { friendlyError } from '@/lib/errors'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { usePrint } from '@/ui/Print'
import { useToast } from '@/ui/Toast'
import { assignDictionary, getProduct, searchProducts, type ProductRow, type StockFilters } from './api'
import { selectableEntries, useDictionary, useRefreshStock } from './hooks'
import { Label, type LabelProduct } from './Label'

const BATCH = 300
/** Sin código propio todavía no hay etiqueta: se puede generar con "Generar código propio". */
const hasCode = <T extends { code: string | null }>(p: T): p is T & { code: string } => !!p.code
const clampInt = (v: string, min: number, max: number) => Math.min(max, Math.max(min, Math.floor(Number(v) || min)))

interface Props {
  open: boolean
  onClose: () => void
  /** productos elegidos a mano; si no hay, se cargan todos los de la lista filtrada */
  selected: ProductRow[]
  filters: StockFilters
}

export function LabelsModal({ open, onClose, selected, filters }: Props) {
  const print = usePrint()
  const toast = useToast()
  const refresh = useRefreshStock()
  const [rows, setRows] = useState<ProductRow[]>([])
  const { data: entries = [] } = useDictionary()
  const [entry, setEntry] = useState('')
  const [generating, setGenerating] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [batch, setBatch] = useState(0)
  const [copies, setCopies] = useState(1)
  const [cols, setCols] = useState(3)

  useEffect(() => {
    if (!open) return
    setBatch(0)
    setError('')
    if (selected.length) { setRows(selected); return }
    let alive = true
    setLoading(true)
    ;(async () => {
      try {
        const acc: ProductRow[] = []
        let offset = 0
        for (;;) {
          const page = await searchProducts({ ...filters, sort: 'code', dir: 'asc' }, offset, 500)
          acc.push(...page.rows)
          offset += page.rows.length
          if (!page.rows.length || offset >= page.total || offset >= 5000) break
        }
        if (alive) setRows(acc)
      } catch (e) {
        if (alive) setError(friendlyError(e))
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [open, selected, filters])

  const all: LabelProduct[] = useMemo(() => rows.filter(hasCode), [rows])
  const withoutCode = useMemo(() => rows.filter((r) => !r.code), [rows])
  const skipped = withoutCode.length

  /** Clasifica los que no tienen código en la entrada elegida del diccionario (CE-001…) y los pasa a la lista de etiquetas. */
  async function generate() {
    if (!entry) return
    setGenerating(true)
    try {
      const ids = withoutCode.map((r) => r.id)
      let assigned = 0
      for (let i = 0; i < ids.length; i += 500) assigned += (await assignDictionary(ids.slice(i, i + 500), entry)).assigned
      const fresh: ProductRow[] = []
      for (let i = 0; i < ids.length; i += 50) {
        const part = await Promise.all(ids.slice(i, i + 50).map((id) => getProduct(id)))
        fresh.push(...part.map((p) => ({ id: p.id, code: p.code } as ProductRow)))
      }
      const byId = new Map(fresh.map((c) => [c.id, c.code]))
      setRows((rs) => rs.map((r) => (byId.get(r.id) ? { ...r, code: byId.get(r.id)! } : r)))
      toast(`${assigned} ${assigned === 1 ? 'producto clasificado' : 'productos clasificados'} en “${entries.find((e) => e.id === entry)?.name}”`)
      refresh()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setGenerating(false)
    }
  }

  // Cada producto se repite tantas veces como "copias": 20 productos x 1 copia = 20 etiquetas.
  const expanded = useMemo(() => all.flatMap((p) => Array.from({ length: copies }, () => p)), [all, copies])
  const batches = Math.ceil(expanded.length / BATCH)
  const current = useMemo(() => expanded.slice(batch * BATCH, (batch + 1) * BATCH), [expanded, batch])
  const picker = (
    <select className="input" style={{ width: 'auto' }} value={entry} onChange={(e) => setEntry(e.target.value)} aria-label="Entrada del diccionario">
      <option value="">Elegí la entrada del diccionario…</option>
      {selectableEntries(entries).map((d) => <option key={d.id} value={d.id}>{d.name} · {d.prefix}-</option>)}
    </select>
  )
  const grid = { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }
  useEffect(() => { if (batch >= batches && batch > 0) setBatch(0) }, [batch, batches])

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Etiquetas${expanded.length ? ` (${expanded.length})` : ''}`}
      sub={selected.length ? 'Los productos que elegiste' : 'Los productos de la lista actual'}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cerrar</button>
          <button
            className="btn primary"
            disabled={!current.length}
            onClick={() => print(<div className="labels print-grid" style={grid}>{current.map((p, i) => <Label key={`${p.code}-${i}`} p={p} />)}</div>)}
          >
            <Icon name="print" />Imprimir {current.length} etiquetas{batches > 1 ? ` (tanda ${batch + 1})` : ''}
          </button>
        </>
      }
    >
      {error && <div className="callout bad"><Icon name="alert" /><div>{error}</div></div>}
      {loading && <p className="muted">Preparando etiquetas…</p>}
      {!loading && !all.length && !error && (
        <div className="empty">
          <b>No hay productos para etiquetar</b>
          {skipped > 0 ? 'Los productos elegidos todavía no tienen código de barras propio.' : 'Elegí productos en la lista o cargá la planilla.'}
          {skipped > 0 && <div className="row" style={{ marginTop: 10, justifyContent: 'center' }}>{picker}<button className="btn primary" disabled={generating || !entry} onClick={() => void generate()}>{generating ? 'Generando…' : `Generar códigos (${skipped})`}</button></div>}
        </div>
      )}
      {all.length > 0 && (
        <>
          <div className="fgrid" style={{ marginBottom: 12 }}>
            <div>
              <label className="f" htmlFor="lbl-copies">Etiquetas por producto</label>
              <input id="lbl-copies" className="input" type="number" min={1} max={100} value={copies} onChange={(e) => setCopies(clampInt(e.target.value, 1, 100))} />
            </div>
            <div>
              <label className="f" htmlFor="lbl-cols">Etiquetas por fila en la hoja</label>
              <select id="lbl-cols" className="input" value={cols} onChange={(e) => setCols(Number(e.target.value))}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          </div>
          <div className="row" style={{ marginBottom: 12 }}>
            {batches > 1 && (
              <select className="input" style={{ width: 'auto' }} value={batch} onChange={(e) => setBatch(Number(e.target.value))} aria-label="Tanda a imprimir">
                {Array.from({ length: batches }, (_, i) => (
                  <option key={i} value={i}>Tanda {i + 1} de {batches} ({i * BATCH + 1}–{Math.min((i + 1) * BATCH, expanded.length)})</option>
                ))}
              </select>
            )}
          </div>
          {skipped > 0 && <div className="callout warn" style={{ marginBottom: 10 }}><Icon name="alert" /><div style={{ flex: 1 }}>{skipped} {skipped === 1 ? 'producto no tiene' : 'productos no tienen'} código propio y no se imprimen. Elegí a qué entrada del diccionario pertenecen y se les genera el código (ej.: CE-001).</div>{picker}<button className="btn sm" disabled={generating || !entry} onClick={() => void generate()}>{generating ? 'Generando…' : 'Generar códigos'}</button></div>}
          <p className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
            {all.length} {all.length === 1 ? 'producto' : 'productos'} × {copies} = <b>{expanded.length} etiquetas</b>, en filas de {cols}. Cada etiqueta lleva el nombre y el código de barras. Salen con borde punteado para recortarlas.
          </p>
          <div className="labels print-grid" style={grid}>{current.slice(0, cols * 2).map((p, i) => <Label key={`${p.code}-${i}`} p={p} />)}</div>
          {current.length > cols * 2 && <p className="hint">Vista previa de las primeras {cols * 2}. Se imprimen las {current.length}.</p>}
          <p className="hint">El tamaño se adapta al ancho de la hoja. Probá primero con una hoja común antes de usar papel de etiquetas.</p>
        </>
      )}
    </Modal>
  )
}
