import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { normalizeScan } from '@/domain/scan'
import { friendlyError } from '@/lib/errors'
import { beep } from '@/lib/sound'
import { Icon } from '@/ui/icons'
import { useToast } from '@/ui/Toast'
import { linkBarcode, searchProducts, type ProductRow } from './api'
import { useRefreshStock } from './hooks'
import { PickProductModal } from './PickProductModal'

interface Entry { key: number; name: string; ref: string; ean: string; result: 'linked' | 'already' }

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
  const [target, setTarget] = useState<ProductRow | null>(null)
  const [log, setLog] = useState<Entry[]>([])
  const [pick, setPick] = useState<null | { barcode: string | null; query: string }>(null)

  const focus = () => inputRef.current?.focus()
  useEffect(focus, [])
  useEffect(() => { pickerOpen.current = !!pick; if (!pick) setTimeout(focus, 50) }, [pick])

  const note = (p: ProductRow, ean: string, result: Entry['result']) =>
    setLog((l) => [{ key: ++seq.current, name: p.name, ref: refOf(p), ean, result }, ...l].slice(0, 200))

  async function link(p: ProductRow, ean: string) {
    try {
      await linkBarcode(p.id, ean)
      beep()
      note(p, ean, 'linked')
      toast(`Código vinculado a ${p.name}`)
      setTarget(null)
      refresh()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    }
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
        note(hit, code, 'already')
        toast(`Ese código ya es de ${hit.name}`, 'warn')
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

  async function onPicked(p: ProductRow) {
    const barcode = pick?.barcode ?? null
    setPick(null)
    if (barcode) await link(p, barcode)
    else chooseTarget(p)
  }

  return (
    <div className="page in">
      <p className="lead">Cargá el código de barras del fabricante sin contar stock. Escaneá el envase: si el código coincide con el de un producto, se guarda solo; si es nuevo, elegís el producto y queda vinculado. O al revés: escribí el código del producto (el nuestro, el del proveedor o el nombre) y después escaneá su envase.</p>
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <div className="sfield" style={{ flex: 1, minWidth: 230 }}>
            <Icon name="scan" />
            <input ref={inputRef} className="input" value={q} onChange={(e) => setQ(e.target.value)}
              onBlur={() => setTimeout(() => { if (!pickerOpen.current && (!document.activeElement || document.activeElement === document.body)) focus() }, 50)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void onScan() } }}
              placeholder={target ? 'Ahora escaneá el código de barras del envase' : 'Escaneá un envase, o escribí el producto, y tocá Enter'} autoComplete="off" aria-label="Código a escanear" />
          </div>
          <button className="btn" onClick={() => navigate('/stock')}>Volver a Stock</button>
        </div>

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
              <thead><tr><th>Producto</th><th>Código</th><th>Código de barras</th><th>Resultado</th></tr></thead>
              <tbody>
                {log.map((e) => (
                  <tr key={e.key}>
                    <td><span className="pname">{e.name}</span></td>
                    <td><span className="tag">{e.ref}</span></td>
                    <td className="mono">{e.ean}</td>
                    <td><span className={`badge ${e.result === 'linked' ? 'b-ok' : 'b-mute'}`}>{e.result === 'linked' ? 'Vinculado' : 'Ya estaba'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted" style={{ marginTop: 12, fontSize: 12.5 }}>{log.filter((e) => e.result === 'linked').length} códigos vinculados en esta sesión. Cada producto guarda un solo código.</p>
      </div>

      <PickProductModal open={!!pick} onClose={() => setPick(null)} onPick={(p) => void onPicked(p)} barcode={pick?.barcode ?? null} initialQuery={pick?.query ?? ''} />
    </div>
  )
}
