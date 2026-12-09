import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { normalizeScan } from '@/domain/scan'
import { friendlyError } from '@/lib/errors'
import { beep } from '@/lib/sound'
import { Icon } from '@/ui/icons'
import { useToast } from '@/ui/Toast'
import { newKey } from '@/lib/idempotency'
import { adjustStock, adoptCatalogItem, getProduct, linkBarcode, searchProducts, type ProductFull, type ProductRow } from './api'
import { useRefreshStock } from './hooks'
import { NewProductModal, type NewProductDefaults } from './ProductModal'
import { PickProductModal } from './PickProductModal'

interface Entry { key: number; name: string; ref: string; ean: string; result: 'linked' | 'already' | 'created'; added: number; stockAfter: number | null }

const isBarcode = (s: string) => /^\d{6,}$/.test(s)
const refOf = (p: ProductRow) => p.code ?? p.internal_ref ?? '—'

/**
 * Carga de códigos de barras del fabricante, sin contar stock. Dos formas, de corrido:
 *  · escanear el código de un envase: si ya está vinculado lo muestra; si no, pide elegir el producto;
 *  · escribir o escanear primero el producto (código propio, del proveedor o nombre) y después escanear su envase.
 */
export function LinkBarcodesPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const refresh = useRefreshStock()
  const inputRef = useRef<HTMLInputElement>(null)
  const pickerOpen = useRef(false)
  const seq = useRef(0)
  const [q, setQ] = useState('')
  /** unidades que se suman al stock con cada lectura; 0 = solo guardar el código */
  const [qty, setQty] = useState('0')
  const [target, setTarget] = useState<ProductRow | null>(null)
  const [log, setLog] = useState<Entry[]>([])
  const [pick, setPick] = useState<null | { barcode: string | null; query: string }>(null)
  const [create, setCreate] = useState<NewProductDefaults | null>(null)

  const focus = () => inputRef.current?.focus()
  useEffect(focus, [])
  useEffect(() => { pickerOpen.current = !!pick || !!create; if (!pick && !create) setTimeout(focus, 50) }, [pick, create])

  const units = Math.max(0, Math.floor(Number(qty) || 0))

  const note = (p: ProductRow, ean: string, result: Entry['result'], added = 0, stockAfter: number | null = null) =>
    setLog((l) => [{ key: ++seq.current, name: p.name, ref: refOf(p), ean, result, added, stockAfter }, ...l].slice(0, 200))

  /** Suma las unidades a lo que hay (con el stock de ese momento) y deja el movimiento en el historial. */
  async function addStock(p: ProductRow, n: number): Promise<number | null> {
    if (n <= 0) return null
    try {
      const fresh = await getProduct(p.id)
      const after = fresh.stock + n
      await adjustStock(newKey(), [{ product_id: p.id, new_qty: after }], 'Carga por escaneo')
      return after
    } catch (e) {
      toast(`No se pudo sumar al stock: ${friendlyError(e)}`, 'bad')
      return null
    }
  }

  async function link(p: ProductRow, ean: string) {
    try {
      await linkBarcode(p.id, ean)
    } catch (e) {
      toast(friendlyError(e), 'bad')
      return
    }
    beep()
    const after = await addStock(p, units)
    note(p, ean, 'linked', after === null ? 0 : units, after)
    toast(after === null ? `Código vinculado a ${p.name}` : `Código vinculado a ${p.name} · +${units} al stock (${after})`)
    setTarget(null)
    refresh()
  }

  function chooseTarget(p: ProductRow) {
    if (p.ean) {
      toast(`${p.name} ya tiene el código ${p.ean}. Para cambiarlo, editá el producto.`, 'warn')
      return
    }
    beep()
    setTarget(p)
  }

  async function onScan() {
    const code = normalizeScan(q)
    if (!code) return
    setQ('')
    try {
      const r = await searchProducts({ q: code, status: 'all', shelf: '', supplier: '', dictionary: '', sort: 'name', dir: 'asc' }, 0, 8)
      const hit = r.rows.find((x) => x.exact)
      if (hit && hit.ean === code) {
        beep()
        const after = await addStock(hit, units)
        note(hit, code, 'already', after === null ? 0 : units, after)
        toast(after === null ? `Ese código ya es de ${hit.name}` : `${hit.name}: +${units} al stock (${after})`, after === null ? 'warn' : '')
        if (after !== null) refresh()
        return
      }
      // Lo escaneado es el código del proveedor del producto (ej. EF173) y todavía no tiene código de barras: se guarda solo.
      if (hit && !hit.ean && hit.internal_ref?.toLowerCase() === code.toLowerCase()) return await link(hit, code)
      if (hit) return chooseTarget(hit)
      // Sin coincidencia exacta: con un producto elegido es su código de barras; sin producto, depende de qué parece.
      if (target) return await link(target, code)
      if (isBarcode(code)) return setPick({ barcode: code, query: '' })
      if (r.rows.length === 1) return chooseTarget(r.rows[0]!)
      setPick({ barcode: null, query: code })
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      focus()
    }
  }

  /** Producto creado a mano desde un código que no estaba en ninguna lista: ya queda con su código y su cantidad. */
  function onCreated(p: ProductFull) {
    setLog((l) => [{ key: ++seq.current, name: p.name, ref: p.code ?? p.internal_ref ?? '—', ean: p.ean ?? '', result: 'created' as const, added: 0, stockAfter: p.counted_at ? p.stock : null }, ...l].slice(0, 200))
    setTarget(null)
    beep()
    refresh()
  }

  async function onPicked(p: ProductRow) {
    const barcode = pick?.barcode ?? null
    setPick(null)
    if (barcode) await link(p, barcode)
    else chooseTarget(p)
  }

  /** Artículo de una lista de proveedor: pasa al sistema con su proveedor y, si hay código escaneado, queda vinculado. */
  async function onPickedCatalog(h: { id: string }) {
    const barcode = pick?.barcode ?? null
    setPick(null)
    try {
      const r = await adoptCatalogItem(h.id, barcode && /^\d{8,14}$/.test(barcode) ? barcode : null)
      const p = await getProduct(r.id)
      const row: ProductRow = { id: p.id, code: p.code, ean: p.ean, internal_ref: p.internal_ref, name: p.name, brand: p.brand, shelf: p.shelf, min_stock: p.min_stock,
        cost: p.cost, price: p.price, stock: p.stock, counted: !!p.counted_at, status: 'ok', active: p.active, exact: true, total_count: 1,
        supplier: r.supplier, dictionary: null, stocked: false }
      refresh()
      if (barcode && p.ean === barcode) {
        beep()
        const after = await addStock(row, units)
        note(row, barcode, 'linked', after === null ? 0 : units, after)
        toast(after === null ? `${p.name} · ${r.supplier} · código vinculado` : `${p.name} · ${r.supplier} · +${units} al stock (${after})`)
      } else {
        chooseTarget(row)
      }
    } catch (e) {
      toast(friendlyError(e), 'bad')
    }
  }

  return (
    <div className="page in">
      <p className="lead">Cargá el código de barras del fabricante; si ponés una cantidad, también se suma al stock. Escaneá el envase: si el código coincide con el de un producto, se guarda solo; si es nuevo, elegís el producto y queda vinculado. O al revés: escribí el código del producto (el nuestro, el del proveedor o el nombre) y después escaneá su envase.</p>
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <div className="sfield" style={{ flex: 1, minWidth: 230 }}>
            <Icon name="scan" />
            <input ref={inputRef} className="input" value={q} onChange={(e) => setQ(e.target.value)}
              onBlur={() => setTimeout(() => { if (!pickerOpen.current && (!document.activeElement || document.activeElement === document.body)) focus() }, 50)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void onScan() } }}
              placeholder={target ? 'Ahora escaneá el código de barras del envase' : 'Escaneá un envase, o escribí el producto, y tocá Enter'} autoComplete="off" aria-label="Código a escanear" />
          </div>
          <div style={{ width: 110 }}>
            <input className="input num" type="number" min={0} value={qty} aria-label="Cantidad a sumar al stock en cada lectura" title="Cantidad que se suma al stock en cada lectura. En 0 solo se guarda el código."
              onChange={(e) => setQty(e.target.value)} onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); focus() } }} />
          </div>
          <button className="btn" onClick={() => navigate('/stock')}>Volver a Stock</button>
        </div>
        <p className="hint" style={{ marginTop: -6, marginBottom: 12 }}>
          <b>Cantidad:</b> {units === 0 ? 'en 0 solo se guarda el código de barras.' : `cada lectura suma ${units} ${units === 1 ? 'unidad' : 'unidades'} al stock del producto.`} Se mantiene entre lecturas: volvé a 0 cuando solo quieras vincular.
        </p>

        {target && (
          <div className="callout info" style={{ marginBottom: 14 }}>
            <Icon name="scan" />
            <div style={{ flex: 1 }}><b>{target.name}</b> · {refOf(target)}{target.brand ? ` · ${target.brand}` : ''}<br />Escaneá su código de barras para vincularlo.</div>
            <button className="btn sm" onClick={() => { setTarget(null); focus() }}>Cancelar</button>
          </div>
        )}

        {log.length === 0 ? (
          <div className="empty"><b>Todavía no cargaste ningún código</b>Escaneá el primer envase para empezar.</div>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Producto</th><th>Código</th><th>Código de barras</th><th>Resultado</th><th className="r">Stock</th></tr></thead>
              <tbody>
                {log.map((e) => (
                  <tr key={e.key}>
                    <td><span className="pname">{e.name}</span></td>
                    <td><span className="tag">{e.ref}</span></td>
                    <td className="mono">{e.ean}</td>
                    <td><span className={`badge ${e.result === 'already' ? 'b-mute' : 'b-ok'}`}>{e.result === 'linked' ? 'Vinculado' : e.result === 'created' ? 'Producto nuevo' : 'Ya estaba'}</span></td>
                    <td className="r num">{e.added > 0 ? <><b>+{e.added}</b> <span className="muted">→ {e.stockAfter}</span></> : e.result === 'created' && e.stockAfter !== null ? <b>{e.stockAfter}</b> : <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted" style={{ marginTop: 12, fontSize: 12.5 }}>{log.filter((e) => e.result === 'linked').length} códigos vinculados y {log.reduce((n, e) => n + e.added, 0).toLocaleString('es-AR')} unidades sumadas al stock en esta sesión. Cada producto guarda un solo código.</p>
      </div>

      <PickProductModal open={!!pick} onClose={() => setPick(null)} onPick={(p) => void onPicked(p)}
        onPickCatalog={(h) => void onPickedCatalog(h)} barcode={pick?.barcode ?? null} initialQuery={pick?.query ?? ''}
        onCreate={(typed) => { const barcode = pick?.barcode ?? ''; setPick(null); setCreate({ ean: barcode, name: barcode ? '' : typed, stock: units || undefined }) }} />
      <NewProductModal open={!!create} onClose={() => setCreate(null)} onCreated={onCreated} defaults={create ?? undefined} />
    </div>
  )
}
