import { useState } from 'react'
import { chunk } from '@/domain/import-products'
import { friendlyError } from '@/lib/errors'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { useToast } from '@/ui/Toast'
import { assignDictionary, moveProductsToShelf, saveDictionaryEntry, type DictionaryEntry, type ProductRow } from './api'
import { selectableEntries, useDictionary, useRefreshStock, useShelves } from './hooks'

/** "Correa elástica" → "CE" · "Amortiguadores" → "AM": una sugerencia, se puede cambiar. */
export function suggestPrefix(name: string): string {
  const words = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().split(/[^A-Z]+/).filter((w) => w.length > 1 || w === 'Y')
  const significant = words.filter((w) => !['DE', 'DEL', 'LA', 'LAS', 'EL', 'LOS', 'Y', 'PARA', 'CON'].includes(w))
  if (significant.length >= 2) return significant.slice(0, 3).map((w) => w[0]).join('').padEnd(2, significant[0]![1] ?? 'X')
  return (significant[0] ?? '').slice(0, 2)
}

/** Alta y edición de las entradas del diccionario: cada una tiene su prefijo (CE) y su numeración (CE-001, CE-002…). */
export function DictionaryModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: entries = [], isLoading } = useDictionary()
  const refresh = useRefreshStock()
  const toast = useToast()
  const [editing, setEditing] = useState<DictionaryEntry | null>(null)
  const [name, setName] = useState('')
  const [prefix, setPrefix] = useState('')
  const [touchedPrefix, setTouchedPrefix] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function reset() { setEditing(null); setName(''); setPrefix(''); setTouchedPrefix(false); setError('') }
  function edit(e: DictionaryEntry) { setEditing(e); setName(e.name); setPrefix(e.prefix); setTouchedPrefix(true); setError('') }

  async function save() {
    setBusy(true); setError('')
    try {
      await saveDictionaryEntry(editing?.id ?? null, name, prefix)
      toast(editing ? 'Entrada actualizada' : `Creamos “${name.trim()}” (${prefix.toUpperCase()}-001, 002…)`)
      refresh()
      reset()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  const locked = !!editing && editing.coded > 0

  return (
    <Modal open={open} onClose={() => { reset(); onClose() }} size="lg" title="Diccionario" sub="Los tipos de producto del negocio. Cada uno tiene un prefijo y genera los códigos: CE-001, CE-002…">
      <div className="fgrid" style={{ alignItems: 'end' }}>
        <div>
          <label className="f" htmlFor="dic-name">{editing ? 'Nombre' : 'Nueva entrada'}</label>
          <input id="dic-name" className="input" data-autofocus value={name} placeholder="Ej.: Correa elástica"
            onChange={(e) => { setName(e.target.value); if (!touchedPrefix && !editing) setPrefix(suggestPrefix(e.target.value)) }} />
        </div>
        <div>
          <label className="f" htmlFor="dic-prefix">Prefijo (2 a 5 letras)</label>
          <input id="dic-prefix" className="input mono" value={prefix} maxLength={5} disabled={locked} placeholder="CE"
            onChange={(e) => { setPrefix(e.target.value.toUpperCase().replace(/[^A-Z]/g, '')); setTouchedPrefix(true) }} />
        </div>
      </div>
      {locked && <p className="hint">El prefijo no se puede cambiar: ya hay productos con código {editing!.prefix}-… (puede estar impreso en etiquetas).</p>}
      {error && <p className="err" role="alert">{error}</p>}
      <div className="row" style={{ margin: '12px 0' }}>
        <button className="btn primary" disabled={busy || !name.trim() || prefix.length < 2} onClick={() => void save()}>{editing ? 'Guardar cambios' : 'Agregar al diccionario'}</button>
        {editing && <button className="btn" onClick={reset}>Cancelar</button>}
      </div>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead><tr><th>Entrada</th><th>Prefijo</th><th className="r">Productos</th><th className="r">Con código</th><th /></tr></thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td><span className="pname">{e.name}</span></td>
                <td><span className="tag">{e.prefix}-</span></td>
                <td className="r num">{e.products.toLocaleString('es-AR')}</td>
                <td className="r num">{e.coded.toLocaleString('es-AR')}</td>
                <td className="r"><button className="btn sm" onClick={() => edit(e)}>Editar</button></td>
              </tr>
            ))}
            {!entries.length && !isLoading && <tr><td colSpan={5}><div className="empty"><b>El diccionario está vacío</b>Agregá la primera entrada, por ejemplo “Correa elástica” con prefijo CE.</div></td></tr>}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

/** Clasifica los productos elegidos: cada uno que no tenga código recibe el siguiente número de la entrada. */
export function AssignDictionaryModal({ open, onClose, items, onDone }: { open: boolean; onClose: () => void; items: ProductRow[]; onDone: () => void }) {
  const { data: entries = [] } = useDictionary()
  const refresh = useRefreshStock()
  const toast = useToast()
  const [entry, setEntry] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = items.filter((p) => !p.code)
  const picked = entries.find((e) => e.id === entry)

  async function run() {
    if (!entry || !pending.length) return
    setBusy(true); setError('')
    try {
      let assigned = 0
      for (const ids of chunk(pending.map((p) => p.id), 500)) assigned += (await assignDictionary(ids, entry)).assigned
      toast(`${assigned} ${assigned === 1 ? 'producto clasificado' : 'productos clasificados'} en “${picked?.name}”`)
      refresh()
      onDone()
      onClose()
    } catch (e) {
      setError(friendlyError(e))
      refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Clasificar en el diccionario" sub={`${items.length} ${items.length === 1 ? 'producto elegido' : 'productos elegidos'}`}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy || !entry || !pending.length} onClick={() => void run()}>{busy ? 'Clasificando…' : `Clasificar ${pending.length}`}</button></>}>
      <label className="f" htmlFor="asg-entry">Entrada del diccionario</label>
      <select id="asg-entry" className="input" value={entry} onChange={(e) => setEntry(e.target.value)}>
        <option value="">Elegí una entrada…</option>
        {selectableEntries(entries).map((e) => <option key={e.id} value={e.id}>{e.name} · {e.prefix}-</option>)}
      </select>
      {items.length > pending.length && (
        <div className="callout info" style={{ marginTop: 12 }}><Icon name="alert" /><div>{items.length - pending.length} ya tienen código y no se cambian: el código puede estar impreso en una etiqueta.</div></div>
      )}
      {picked && pending.length > 0 && <p className="hint">Van a recibir códigos desde {picked.prefix}-{String(1 + picked.coded).padStart(3, '0')} aproximadamente, en orden alfabético.</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  )
}

/** Mueve los productos elegidos a una estantería de una sola vez. */
export function MoveShelfModal({ open, onClose, items, onDone }: { open: boolean; onClose: () => void; items: ProductRow[]; onDone: () => void }) {
  const { data: shelves = [] } = useShelves()
  const refresh = useRefreshStock()
  const toast = useToast()
  const [shelf, setShelf] = useState('')
  const [clear, setClear] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const target = clear ? null : shelf
  const ready = clear || !!shelf

  async function run() {
    if (!ready || !items.length) return
    setBusy(true); setError('')
    try {
      let moved = 0
      for (const ids of chunk(items.map((p) => p.id), 500)) moved += (await moveProductsToShelf(ids, target)).moved
      toast(target
        ? `${moved} ${moved === 1 ? 'producto movido' : 'productos movidos'} a ${target}`
        : `${moved} ${moved === 1 ? 'producto quedó' : 'productos quedaron'} sin ubicación`)
      refresh()
      onDone()
      onClose()
    } catch (e) {
      setError(friendlyError(e))
      refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Mover a una estantería" sub={`${items.length} ${items.length === 1 ? 'producto elegido' : 'productos elegidos'}`}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy || !ready || !items.length} onClick={() => void run()}>{busy ? 'Moviendo…' : `Mover ${items.length}`}</button></>}>
      <label className="f" htmlFor="mv-shelf">Estantería</label>
      <select id="mv-shelf" className="input" value={shelf} disabled={clear} onChange={(e) => setShelf(e.target.value)}>
        <option value="">Elegí una estantería…</option>
        {shelves.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
      </select>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}>
        <input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} /> Dejarlos sin ubicación
      </label>
      <p className="hint">Los que ya están en ese lugar no cambian. Cada movimiento queda en el historial.</p>
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  )
}
