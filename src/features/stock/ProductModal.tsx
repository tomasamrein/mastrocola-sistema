import { useState } from 'react'
import { formatMeasure } from '@/domain/product-attrs'
import { friendlyError } from '@/lib/errors'
import { newKey } from '@/lib/idempotency'
import { formatMoney, marginPct, toCents } from '@/lib/money'
import { Barcode } from '@/ui/Barcode'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { usePrint } from '@/ui/Print'
import { useToast } from '@/ui/Toast'
import { adjustStock, assignOwnCodes, restoreProduct, saveProduct, type Movement, type ProductFull } from './api'
import { DeleteModal } from './DeleteModal'
import { Label } from './Label'
import { ProductForm } from './ProductForm'
import { useDictionary, useEquivalents, useMovements, useProduct, useRefreshStock, useShelves, useSuppliers } from './hooks'
import { StatusBadge, statusOf } from './status'

const MOVE_LABEL: Record<Movement['type'], [string, string]> = {
  venta: ['Venta', 'b-info'], ingreso: ['Ingreso', 'b-ok'], ajuste: ['Ajuste', 'b-low'], devolucion: ['Devolución', 'b-ok'],
}
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' })

type Tab = 'res' | 'mov' | 'edit'

export function ProductModal({ id, onClose, onDeleted, startTab = 'res' }: { id: string | null; onClose: () => void; onDeleted?: (id: string) => void; startTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(startTab)
  const { data: p, isLoading } = useProduct(id)
  const { data: moves } = useMovements(id, tab === 'mov')
  const { data: equivalents = [] } = useEquivalents(id)
  const { data: shelves = [] } = useShelves()
  const { data: suppliers = [] } = useSuppliers()
  const { data: dictionary = [] } = useDictionary()
  const refresh = useRefreshStock()
  const toast = useToast()
  const print = usePrint()
  const [busy, setBusy] = useState(false)
  const [count, setCount] = useState('')
  const [why, setWhy] = useState('Conteo de estantería')
  const [adjKey, setAdjKey] = useState(newKey)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const shelfName = p?.shelf ? shelves.find((s) => s.code === p.shelf)?.name : null

  async function onSave(input: Parameters<typeof saveProduct>[1]) {
    if (!p) return
    setBusy(true)
    try {
      await saveProduct(p.id, input)
      toast('Producto actualizado')
      refresh()
      setTab('res')
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  async function onOwnCode() {
    if (!p) return
    setBusy(true)
    try {
      const [c] = await assignOwnCodes([p.id])
      toast(c ? `Código propio generado: ${c.code}` : 'Este producto ya tiene código')
      refresh()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  async function onRestore() {
    if (!p) return
    setBusy(true)
    try {
      await restoreProduct(p.id)
      toast('Producto restaurado')
      refresh()
      onClose()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  async function onAdjust() {
    if (!p) return
    const n = Number(count)
    if (count.trim() === '' || !Number.isInteger(n) || n < 0) return toast('Escribí la cantidad contada (un número entero desde 0)', 'warn')
    setBusy(true)
    try {
      const r = await adjustStock(adjKey, [{ product_id: p.id, new_qty: n }], why)
      toast(r.changed ? `Stock ajustado (${r.items[0]!.diff > 0 ? '+' : ''}${r.items[0]!.diff})` : 'Contado: la cantidad coincide')
      setAdjKey(newKey())
      setCount('')
      refresh()
      setTab('res')
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={!!id}
      onClose={onClose}
      title={p?.name ?? 'Producto'}
      sub={p ? <>{p.brand ?? 'Sin marca'} · <span className="mono">{p.code ?? 'Sin código todavía'}</span></> : undefined}
      footer={p && !p.active ? (
        <button className="btn primary" disabled={busy} onClick={() => void onRestore()}>Restaurar producto</button>
      ) : p && tab !== 'edit' ? (
        <>
          {p.code && <button className="btn" onClick={() => print(<div className="labels"><Label p={{ name: p.name, code: p.code! }} /></div>)}><Icon name="tag" />Imprimir etiqueta</button>}
          <button className="btn primary" onClick={() => setTab('edit')}><Icon name="edit" />Editar o contar</button>
        </>
      ) : undefined}
    >
      {isLoading || !p ? <p className="muted">Cargando…</p> : (
        <>
          <div className="tabs" role="tablist">
            {([['res', 'Resumen'], ['mov', 'Movimientos'], ['edit', 'Editar']] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
          <div style={{ marginTop: 14 }}>
            {tab === 'res' && (
              <>
                {!p.active && <div className="callout warn" style={{ marginBottom: 12 }}><Icon name="alert" /><div>Este producto está archivado: no aparece en la lista ni en los totales. Su historial se conserva. Para volver a usarlo, restauralo.</div></div>}
                <div className="row" style={{ marginBottom: 6 }}>
                  <StatusBadge status={statusOf(p)} />
                  <span className="tag">{p.shelf ? `Estantería ${p.shelf}` : 'Sin ubicación'}</span>
                  {shelfName && <span className="muted" style={{ fontSize: 12.5 }}>{shelfName}</span>}
                </div>
                <div className="kv">
                  <div><small>En stock</small><b className="num">{p.counted_at ? p.stock : 'Sin contar'}</b></div>
                  <div><small>Mínimo</small><b className="num">{p.min_stock}</b></div>
                  <div><small>Precio</small><b className="num">{formatMoney(toCents(p.price))}</b></div>
                  <div><small>Margen</small><b className="num">{p.cost > 0 ? `${Math.round(marginPct(toCents(p.price), toCents(p.cost)))}%` : '—'}</b></div>
                </div>
                <div className="grid g2">
                  {p.code
                    ? <div className="bcwrap"><Barcode code={p.code} height={64} /><code>{p.code}</code></div>
                    : <div className="bcwrap"><span className="muted" style={{ fontSize: 12.5 }}>Sin código de barras propio todavía. Podés darle uno para imprimir la etiqueta y pegarla en el producto, o elegir su entrada del diccionario en “Editar” (ej.: CE-001).</span><button className="btn sm primary" style={{ marginTop: 8 }} disabled={busy} onClick={() => void onOwnCode()}><Icon name="tag" />Generar código propio</button></div>}
                  <div>
                    {p.supplier_id && <div className="sumrow"><span>Proveedor</span><b>{suppliers.find((s) => s.id === p.supplier_id)?.name ?? '—'}</b></div>}
                    {p.dictionary_id && <div className="sumrow"><span>Diccionario</span><b>{dictionary.find((d) => d.id === p.dictionary_id)?.name ?? '—'}</b></div>}
                    <div className="sumrow"><span>Costo</span><b className="num">{p.cost > 0 ? formatMoney(toCents(p.cost)) : '—'}</b></div>
                    <div className="sumrow"><span>Código del fabricante</span><b>{p.ean ?? '—'}</b></div>
                    <div className="sumrow"><span>Código interno</span><b>{p.internal_ref ?? '—'}</b></div>
                    {p.part_type && <div className="sumrow"><span>Tipo</span><b>{p.part_type}</b></div>}
                    {p.vehicle && <div className="sumrow"><span>Vehículo</span><b>{p.vehicle}</b></div>}
                    {p.measure_mm !== null && <div className="sumrow"><span>Medida</span><b>{formatMeasure(p.measure_mm)}</b></div>}
                    {p.equiv_code && <div className="sumrow"><span>Equivale a</span><b>{p.equiv_code}</b></div>}
                  </div>
                </div>
                {equivalents.length > 0 && (
                  <div style={{ marginTop: 14 }}>
                    <b style={{ fontSize: 13 }}>Equivalentes{p.measure_mm !== null ? ` (misma medida: ${formatMeasure(p.measure_mm)})` : ''}</b>
                    {p.counted_at && p.stock <= 0 && equivalents.some((e) => e.counted && e.stock > 0) && (
                      <div className="callout info" style={{ margin: '8px 0' }}><Icon name="alert" /><div>Este no tiene stock, pero hay equivalentes disponibles.</div></div>
                    )}
                    <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Código</th><th>Marca</th><th>Estantería</th><th className="r">Stock</th><th className="r">Precio</th></tr></thead><tbody>
                      {equivalents.map((e) => (
                        <tr key={e.id}>
                          <td><span className="pname">{e.internal_ref ?? e.code ?? '—'}</span></td>
                          <td>{e.brand ?? '—'}</td>
                          <td>{e.shelf ?? '—'}</td>
                          <td className="r num"><b>{e.counted ? e.stock : 'Sin contar'}</b></td>
                          <td className="r num">{e.price > 0 ? formatMoney(toCents(e.price)) : '—'}</td>
                        </tr>
                      ))}
                    </tbody></table></div>
                  </div>
                )}
                {!p.counted_at && <div className="callout info" style={{ marginTop: 14 }}><Icon name="alert" /><div>Todavía no se contó este producto. Cuando lo cuentes, empieza a avisar si queda poco.</div></div>}
              </>
            )}
            {tab === 'mov' && (moves?.length ? (
              <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Cuándo</th><th>Tipo</th><th className="r">Cant.</th><th>Detalle</th></tr></thead><tbody>
                {moves.map((m) => (
                  <tr key={m.id}>
                    <td className="num">{fmtDate(m.created_at)}</td>
                    <td><span className={`badge ${MOVE_LABEL[m.type][1]}`}>{MOVE_LABEL[m.type][0]}</span></td>
                    <td className="r num"><b>{m.qty > 0 ? '+' : ''}{m.qty}</b></td>
                    <td>{m.reason ?? '—'}</td>
                  </tr>
                ))}
              </tbody></table></div>
            ) : <div className="empty">Sin movimientos todavía.</div>)}
            {tab === 'edit' && (
              <>
                <ProductForm formId="edit" initial={p} shelves={shelves} suppliers={suppliers} dictionary={dictionary} busy={busy} submitLabel="Guardar cambios" onSubmit={(i) => void onSave(i)} onCancel={() => setTab('res')} />
                <div className="card" style={{ marginTop: 16, boxShadow: 'none', background: 'var(--surface-2)' }}>
                  <h2 style={{ fontSize: 14 }}>Ajustar stock <small>Después de contar en la estantería</small></h2>
                  <div className="fgrid">
                    <div><label className="f" htmlFor="cnt">Cantidad contada (hoy el sistema tiene {p.stock})</label><input id="cnt" className="input" type="number" min={0} value={count} onChange={(e) => setCount(e.target.value)} /></div>
                    <div><label className="f" htmlFor="why">Motivo</label>
                      <select id="why" className="input" value={why} onChange={(e) => setWhy(e.target.value)}>
                        {['Conteo de estantería', 'Conteo inicial', 'Rotura', 'Faltante', 'Devolución de cliente'].map((m) => <option key={m}>{m}</option>)}
                      </select>
                    </div>
                  </div>
                  <button className="btn" style={{ marginTop: 12 }} disabled={busy} onClick={() => void onAdjust()}>Aplicar ajuste</button>
                </div>
                <div className="row" style={{ marginTop: 16 }}>
                  <span className="sp" />
                  <button className="btn sm danger" disabled={busy} onClick={() => setConfirmDelete(true)}>Eliminar producto</button>
                </div>
                <DeleteModal open={confirmDelete} onClose={() => setConfirmDelete(false)} items={[{ id: p.id, name: p.name }]} onDone={() => { onDeleted?.(p.id); onClose() }} />
              </>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}

export interface NewProductDefaults { ean?: string; name?: string; stock?: number }

/** Alta manual. Sin proveedor por defecto; con `defaults` llega precargado (ej.: el código de barras recién escaneado). */
export function NewProductModal({ open, onClose, onCreated, defaults }: { open: boolean; onClose: () => void; onCreated: (p: ProductFull) => void; defaults?: NewProductDefaults }) {
  const { data: shelves = [] } = useShelves()
  const { data: suppliers = [] } = useSuppliers()
  const { data: dictionary = [] } = useDictionary()
  const refresh = useRefreshStock()
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  async function onSubmit(input: Parameters<typeof saveProduct>[1], stock: number | null) {
    setBusy(true)
    try {
      const created = await saveProduct(null, input)
      if (stock !== null) await adjustStock(newKey(), [{ product_id: created.id, new_qty: stock }], 'Carga inicial')
      toast(`Creamos ${created.name}${created.code ? ` (${created.code})` : ''}`)
      refresh()
      onClose()
      onCreated(created)
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Nuevo producto" sub={defaults?.ean ? <>Código de barras <span className="mono">{defaults.ean}</span> · queda “Sin proveedor” salvo que elijas uno</> : 'Si no tiene código de barras, elegí “Código propio” y se genera uno para imprimir la etiqueta'}>
      <ProductForm formId="new" initial={null} defaults={{ ...defaults, dictionary: defaults?.ean ? '' : dictionary.find((d) => d.prefix === 'MAS')?.id ?? '' }} shelves={shelves} suppliers={suppliers} dictionary={dictionary} busy={busy} askStock submitLabel="Guardar y ver etiqueta" onSubmit={(i, s) => void onSubmit(i, s)} onCancel={onClose} />
    </Modal>
  )
}
