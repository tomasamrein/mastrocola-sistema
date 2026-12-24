import { useState, type FormEvent } from 'react'
import { chunk } from '@/domain/import-products'
import { friendlyError } from '@/lib/errors'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { useToast } from '@/ui/Toast'
import { deleteCategory, saveCategory, setProductCategory, type Category, type ProductRow } from './api'
import { useCategories, useRefreshStock } from './hooks'

/** Asignar un rubro a los productos elegidos en Stock (o dejarlos sin rubro). Se puede crear el rubro ahí mismo. */
export function AssignCategoryModal({ open, onClose, items, onDone }: { open: boolean; onClose: () => void; items: ProductRow[]; onDone: () => void }) {
  const { data: categories = [] } = useCategories()
  const refresh = useRefreshStock()
  const toast = useToast()
  const [cat, setCat] = useState('')
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const NONE = '__none__', NEW = '__new__'
  const ready = cat === NONE || (cat === NEW ? !!newName.trim() : !!cat)

  async function run() {
    if (!ready || !items.length) return
    setBusy(true); setError('')
    try {
      let target: string | null = cat === NONE ? null : cat
      let label = categories.find((c) => c.id === cat)?.name ?? ''
      if (cat === NEW) { const c = await saveCategory(null, newName); target = c.id; label = c.name }
      let changed = 0
      for (const ids of chunk(items.map((p) => p.id), 500)) changed += (await setProductCategory(ids, target)).changed
      toast(target ? `${changed} ${changed === 1 ? 'producto pasó' : 'productos pasaron'} al rubro ${label}` : `${changed} ${changed === 1 ? 'producto quedó' : 'productos quedaron'} sin rubro`)
      refresh(); onDone(); onClose(); setCat(''); setNewName('')
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Asignar rubro" sub={`${items.length} ${items.length === 1 ? 'producto elegido' : 'productos elegidos'}`}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy || !ready || !items.length} onClick={() => void run()}>{busy ? 'Guardando…' : 'Asignar'}</button></>}>
      <label className="f" htmlFor="as-cat">Rubro</label>
      <select id="as-cat" className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
        <option value="">Elegí un rubro…</option>
        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        <option value={NEW}>+ Crear un rubro nuevo</option>
        <option value={NONE}>Dejarlos sin rubro</option>
      </select>
      {cat === NEW && <><label className="f" htmlFor="as-new">Nombre del rubro</label><input id="as-new" className="input" data-autofocus value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ej.: Frenos" maxLength={60} /></>}
      <p className="hint">El rubro ordena las métricas (“Qué rubro mueve el negocio”) sin importar en qué estantería esté cada repuesto.</p>
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  )
}

/** Lista de rubros para Ajustes: crear, renombrar y borrar (los productos quedan sin rubro). */
export function CategoriesCard() {
  const { data: categories = [], isLoading } = useCategories()
  const refresh = useRefreshStock()
  const toast = useToast()
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)
  const [removing, setRemoving] = useState<Category | null>(null)
  const [busy, setBusy] = useState(false)

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try { const c = await saveCategory(null, name); toast(`Rubro ${c.name} creado`); setName(''); refresh() } catch (err) { toast(friendlyError(err), 'bad') } finally { setBusy(false) }
  }
  async function rename() {
    if (!editing) return
    setBusy(true)
    try { await saveCategory(editing.id, editing.name); setEditing(null); refresh() } catch (err) { toast(friendlyError(err), 'bad') } finally { setBusy(false) }
  }
  async function remove() {
    if (!removing) return
    setBusy(true)
    try { const r = await deleteCategory(removing.id); toast(`Rubro borrado${r.released ? `: ${r.released} ${r.released === 1 ? 'producto quedó' : 'productos quedaron'} sin rubro` : ''}`); setRemoving(null); refresh() } catch (err) { toast(friendlyError(err), 'bad') } finally { setBusy(false) }
  }

  return (
    <div className="card">
      <h2>Rubros <small>Ordenan las métricas, aparte de la estantería</small></h2>
      <form className="row" onSubmit={add} style={{ marginBottom: 10 }}>
        <input className="input" style={{ flex: 1, minWidth: 160 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nuevo rubro (ej.: Frenos)" aria-label="Nombre del rubro nuevo" maxLength={60} />
        <button className="btn primary" disabled={busy || !name.trim()}><Icon name="plus" />Agregar</button>
      </form>
      {isLoading ? <div className="empty">Cargando…</div> : categories.length === 0 ? (
        <div className="empty"><b>Todavía no hay rubros</b>Creá los rubros del negocio y asignalos desde Stock (elegí productos → “Rubro”) o en la ficha de cada repuesto.</div>
      ) : (
        <div className="list" style={{ maxHeight: 320, overflowY: 'auto' }}>
          {categories.map((c) => (
            <div key={c.id} className="li">
              {editing?.id === c.id ? (
                <form className="row" style={{ flex: 1 }} onSubmit={(e) => { e.preventDefault(); void rename() }}>
                  <input className="input" style={{ flex: 1 }} data-autofocus autoFocus value={editing.name} onChange={(e) => setEditing({ id: c.id, name: e.target.value })} aria-label={`Nuevo nombre de ${c.name}`} maxLength={60} />
                  <button className="btn sm primary" disabled={busy}>Guardar</button>
                  <button type="button" className="btn sm" onClick={() => setEditing(null)}>Cancelar</button>
                </form>
              ) : (
                <>
                  <div className="t"><b>{c.name}</b><span>{c.products} {c.products === 1 ? 'producto' : 'productos'}</span></div>
                  <button className="btn sm ghost" onClick={() => setEditing({ id: c.id, name: c.name })} aria-label={`Renombrar ${c.name}`}><Icon name="edit" /></button>
                  <button className="btn sm ghost" onClick={() => setRemoving(c)} aria-label={`Borrar ${c.name}`}>×</button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
      {removing && (
        <Modal open onClose={() => setRemoving(null)} size="sm" title={`Borrar el rubro ${removing.name}`}
          footer={<><button className="btn" onClick={() => setRemoving(null)}>Cancelar</button><button className="btn danger" disabled={busy} onClick={() => void remove()}>Borrar rubro</button></>}>
          <p>{removing.products > 0 ? `Sus ${removing.products} ${removing.products === 1 ? 'producto queda' : 'productos quedan'} sin rubro. ` : ''}Los productos y las ventas no se tocan.</p>
        </Modal>
      )}
    </div>
  )
}
