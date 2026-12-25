import { Fragment, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { costRise, marginWith, purchaseTotal } from '@/domain/receive'
import { normalizeScan } from '@/domain/scan'
import { toCsv } from '@/domain/csv'
import { friendlyError } from '@/lib/errors'
import { formatMoney, fromCents, parseMoney, toCents } from '@/lib/money'
import { newKey } from '@/lib/idempotency'
import { beep } from '@/lib/sound'
import { Icon } from '@/ui/icons'
import { useToast } from '@/ui/Toast'
import { adjustStock, adoptCatalogItem, findCatalog, getProduct, linkBarcode, receiveGoods, searchProducts, type CatalogHit, type ProductFull, type ProductRow } from './api'
import { useRefreshStock } from './hooks'
import { NewProductModal, type NewProductDefaults } from './ProductModal'
import { CatalogChoiceModal } from './CatalogChoiceModal'
import { PickProductModal } from './PickProductModal'
import { PurchaseReportModal, readPurchaseFile, type PurchaseReport } from './PurchaseImport'

type Mode = 'count' | 'receive'
interface Line {
  id: string; code: string | null; name: string; shelf: string | null; before: number; counted: boolean; qty: number; supplier: string | null
  /** Ingreso: costo de esta compra tal como se escribe (vacío = no se informa) y los valores actuales para comparar. */
  costText: string; prevCost: number; price: number
}
const moneyText = (cents: number) => (cents > 0 ? formatMoney(cents, { decimals: cents % 100 ? 2 : 0 }).replace(/^\$\s/, '') : '')

const COPY = {
  count: {
    lead: 'Escaneá cada repuesto: cada lectura suma 1 unidad al conteo. Si el código es nuevo, te pedimos elegir el producto y queda vinculado. Al terminar, guardá.',
    placeholder: 'Escaneá el repuesto (o escribí su código, ej. CE-001) y tocá Enter',
    save: 'Guardar conteo',
    empty: 'Escaneá el primer repuesto para empezar.',
    headQty: 'Contado',
    note: 'Lo que no escanees queda como estaba.',
  },
  receive: {
    lead: 'Escaneá cada repuesto que entra: cada lectura suma 1 unidad. Revisá el costo de la factura (queda como el costo del producto). Al terminar, confirmá el ingreso y el stock se actualiza de una vez.',
    placeholder: 'Escaneá el repuesto que entra y tocá Enter',
    save: 'Confirmar ingreso',
    empty: 'Escaneá el primer repuesto que llegó.',
    headQty: 'Entra',
    note: 'El stock se suma recién al confirmar.',
  },
} as const

/** Planilla modelo para importar compras (abre en Excel). */
function downloadTemplate() {
  const csv = toCsv(['Código', 'Descripción', 'Cantidad', 'Costo unitario'], [['AR-1001', 'Filtro de aceite (ejemplo)', 4, 1200.5], ['7791234567890', 'Bujía (ejemplo, código de barras)', 2, 900]])
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'planilla-de-compras.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/** Un código con solo números y 6 o más dígitos es de un envase (EAN/UPC): se puede vincular a un producto. */
const isBarcode = (s: string) => /^\d{6,}$/.test(s)

export function ScanPage({ mode }: { mode: Mode }) {
  const c = COPY[mode]
  const navigate = useNavigate()
  const toast = useToast()
  const refresh = useRefreshStock()
  const inputRef = useRef<HTMLInputElement>(null)
  const pickerOpen = useRef(false)
  const [q, setQ] = useState('')
  const [note, setNote] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [flash, setFlash] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState(newKey)
  const [pick, setPick] = useState<null | { barcode: string | null; query: string }>(null)
  const [create, setCreate] = useState<NewProductDefaults | null>(null)
  const [choose, setChoose] = useState<null | { code: string; hits: CatalogHit[] }>(null)
  const [report, setReport] = useState<PurchaseReport | null>(null)
  const [reading, setReading] = useState(false)
  const [over, setOver] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const focus = () => inputRef.current?.focus()
  useEffect(focus, [])
  useEffect(() => { pickerOpen.current = !!pick || !!create || !!choose || !!report; if (!pick && !create && !choose && !report) setTimeout(focus, 50) }, [pick, create, choose, report])

  function addLine(p: ProductRow) {
    beep()
    setFlash(p.id)
    setTimeout(() => setFlash(null), 900)
    setLines((ls) =>
      ls.some((l) => l.id === p.id)
        ? ls.map((l) => (l.id === p.id ? { ...l, qty: l.qty + 1 } : l))
        : [{ id: p.id, code: p.code, name: p.name, shelf: p.shelf, before: p.stock, counted: p.counted, qty: 1, supplier: p.supplier,
            costText: moneyText(toCents(p.cost)), prevCost: toCents(p.cost), price: toCents(p.price) }, ...ls])
  }

  async function onScan() {
    const code = normalizeScan(q)
    if (!code) return
    setQ('')
    try {
      const r = await searchProducts({ q: code, status: 'all', shelf: '', supplier: '', dictionary: '', sort: 'name', dir: 'asc' }, 0, 8)
      const hit = r.rows.find((x) => x.exact) ?? (!isBarcode(code) && r.rows.length === 1 ? r.rows[0] : undefined)
      if (hit) return addLine(hit)
      // No es un producto del sistema todavía: ¿está en el catálogo de algún proveedor?
      const cat = await findCatalog(code)
      if (cat.length === 1 && cat[0]!.matched === 'ean') return await adopt(cat[0]!)
      if (cat.length) return setChoose({ code, hits: cat })
      if (isBarcode(code)) return setPick({ barcode: code, query: '' })
      if (/^[A-Z]{2,5}-\d{3,}$/i.test(code)) return toast(`No existe el producto ${code}`, 'warn')
      setPick({ barcode: null, query: code })
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      focus()
    }
  }

  /** Pasa la fila del catálogo a producto del sistema (con su proveedor) y la suma a la tanda. */
  async function adopt(h: { id: string }, barcode: string | null = null) {
    try {
      const r = await adoptCatalogItem(h.id, barcode && /^\d{8,14}$/.test(barcode) ? barcode : null)
      const p = await getProduct(r.id)
      setChoose(null)
      beep()
      toast(`${p.name} · ${r.supplier}`)
      refresh()
      addLine({ id: p.id, code: p.code, ean: p.ean, internal_ref: p.internal_ref, name: p.name, brand: p.brand, shelf: p.shelf, min_stock: p.min_stock,
        cost: p.cost, price: p.price, stock: p.stock, counted: !!p.counted_at, status: 'ok', active: p.active, exact: true, total_count: 1,
        supplier: r.supplier, dictionary: null, stocked: false })
    } catch (e) {
      toast(friendlyError(e), 'bad')
    }
  }

  async function onPicked(p: ProductRow) {
    const barcode = pick?.barcode
    try {
      if (barcode) {
        await linkBarcode(p.id, barcode)
        toast(`Código vinculado a ${p.name}`)
        refresh()
      }
      setPick(null)
      addLine({ ...p, ean: barcode ?? p.ean })
    } catch (e) {
      toast(friendlyError(e), 'bad')
    }
  }

  /** Producto cargado a mano (no estaba en ninguna lista). Si ya se cargó con su cantidad, no se suma a la tanda para no contarlo dos veces. */
  function onCreated(p: ProductFull) {
    refresh()
    if (p.counted_at) { beep(); toast(`${p.name} cargado con ${p.stock} ${p.stock === 1 ? 'unidad' : 'unidades'}`); return }
    addLine({ id: p.id, code: p.code, ean: p.ean, internal_ref: p.internal_ref, name: p.name, brand: p.brand, shelf: p.shelf, min_stock: p.min_stock,
      cost: p.cost, price: p.price, stock: p.stock, counted: !!p.counted_at, status: 'ok', active: p.active, exact: true, total_count: 1,
      supplier: null, dictionary: null, stocked: true })
  }

  /** Planilla de compras del proveedor: los renglones reconocidos se suman a la lista con su cantidad y costo. */
  async function onPurchaseFile(file: File | undefined) {
    if (!file) return
    setReading(true)
    try {
      const { lines: imported, report: rep } = await readPurchaseFile(file)
      setLines((ls) => {
        let next = [...ls]
        for (const it of imported) {
          const p = it.product
          const costText = it.cost !== null ? moneyText(it.cost) : moneyText(toCents(p.cost))
          const i = next.findIndex((l) => l.id === p.id)
          if (i >= 0) next[i] = { ...next[i]!, qty: next[i]!.qty + it.qty, costText: it.cost !== null ? costText : next[i]!.costText }
          else next = [...next, { id: p.id, code: p.code, name: p.name, shelf: p.shelf, before: p.stock, counted: p.counted, qty: it.qty, supplier: p.supplier,
            costText, prevCost: toCents(p.cost), price: toCents(p.price) }]
        }
        return next
      })
      if (!note.trim()) setNote(file.name.replace(/\.(xlsx|csv|txt)$/i, ''))
      setReport(rep)
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setReading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function save() {
    if (!lines.length) return
    if (mode === 'receive' && lines.some((l) => l.qty < 1)) return toast('Hay productos con cantidad 0: ponéles una cantidad o quitalos', 'warn')
    if (mode === 'receive' && lines.some((l) => l.costText.trim() && parseMoney(l.costText) === null)) return toast('Hay un costo mal escrito: usá números, por ejemplo 12.500,50', 'warn')
    setBusy(true)
    try {
      if (mode === 'count') {
        const r = await adjustStock(key, lines.map((l) => ({ product_id: l.id, new_qty: l.qty })), 'Conteo inicial')
        toast(`Conteo guardado: ${lines.length} productos (${r.changed} con diferencia)`)
      } else {
        const r = await receiveGoods(key, lines.map((l) => {
          const c = l.costText.trim() ? parseMoney(l.costText) : null
          return { product_id: l.id, qty: l.qty, unit_cost: c === null ? null : fromCents(c) }
        }), note.trim())
        toast(`Ingreso ${r.number} confirmado: ${r.units} unidades de ${r.products} productos${r.total_cost ? ` · compra ${formatMoney(toCents(r.total_cost))}` : ''}`)
      }
      setLines([])
      setNote('')
      setKey(newKey())
      refresh()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
      focus()
    }
  }

  const units = lines.reduce((n, l) => n + l.qty, 0)
  const total = purchaseTotal(lines.map((l) => ({ qty: l.qty, cost: l.costText.trim() ? parseMoney(l.costText) : null })))

  return (
    <div className="page in">
      <p className="lead">{c.lead}</p>
      <div className={`card ${over && lines.length ? 'dragover' : ''}`}
        onDragOver={mode === 'receive' ? (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } } : undefined}
        onDragLeave={mode === 'receive' ? (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) } : undefined}
        onDrop={mode === 'receive' ? (e) => { e.preventDefault(); setOver(false); void onPurchaseFile(e.dataTransfer.files[0]) } : undefined}>
        <div className="row" style={{ marginBottom: 14 }}>
          <div className="sfield" style={{ flex: 1, minWidth: 230 }}>
            <Icon name="scan" />
            <input ref={inputRef} className="input" value={q} onChange={(e) => setQ(e.target.value)}
              onBlur={() => setTimeout(() => { if (!pickerOpen.current && (!document.activeElement || document.activeElement === document.body)) focus() }, 50)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void onScan() } }}
              placeholder={c.placeholder} autoComplete="off" aria-label="Código a escanear" />
          </div>
          {mode === 'receive' && (
            <>
              <input ref={fileRef} type="file" accept=".xlsx,.csv,.txt" hidden onChange={(e) => void onPurchaseFile(e.target.files?.[0])} />
              <button className="btn" disabled={reading} onClick={() => fileRef.current?.click()} title="Factura o remito del proveedor en Excel: código, cantidad y costo"><Icon name="upload" />{reading ? 'Leyendo…' : 'Desde Excel'}</button>
            </>
          )}
          <button className="btn hide-m" onClick={() => navigate('/stock')}>Volver a Stock</button>
          <button className="btn primary" disabled={!lines.length || busy} onClick={() => void save()}>{busy ? 'Guardando…' : `${c.save} (${lines.length})`}</button>
        </div>
        {mode === 'receive' && (
          <input className="input" style={{ marginBottom: 14 }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Proveedor o número de remito (opcional)" aria-label="Proveedor o remito" />
        )}

        {lines.length === 0 ? (
          mode === 'receive' ? (
            <div className={`dropzone ${over ? 'over' : ''}`}>
              <div className="ic"><Icon name={over ? 'upload' : 'scan'} /></div>
              <b>{over ? 'Soltá la factura para cargarla' : 'Escaneá el primer repuesto que llegó'}</b>
              <p>O arrastrá acá la factura del proveedor en Excel (código, cantidad y costo), o tocá “Desde Excel”.<br />
                <button type="button" className="linkbtn" onClick={downloadTemplate}>Bajar planilla modelo</button></p>
            </div>
          ) : (
            <div className="empty"><b>Todavía no contaste nada</b>{c.empty}</div>
          )
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Producto</th><th>Lugar</th><th className="r">Hay ahora</th><th className="r">{c.headQty}</th>{mode === 'receive' && <th className="r">Costo unit.</th>}<th /></tr></thead>
              <tbody>
                {lines.map((l) => {
                  const cost = l.costText.trim() ? parseMoney(l.costText) : null
                  const rise = mode === 'receive' ? costRise(l.prevCost, cost) : null
                  const margin = rise !== null && cost !== null ? marginWith(l.price, cost) : null
                  return (<Fragment key={l.id}>
                  <tr style={flash === l.id ? { background: 'var(--accent-soft)' } : undefined}>
                    <td>
                      <span className="pname">{l.name}</span><span className="psub">{l.code ?? 'sin código'}{l.supplier ? ` · ${l.supplier}` : ''}</span>
                      {mode === 'receive' && !l.counted && <span className="badge b-mute" style={{ marginTop: 4 }}>Sin contar todavía</span>}
                    </td>
                    <td>{l.shelf ? <span className="tag">{l.shelf}</span> : <span className="muted">—</span>}</td>
                    <td className="r num muted">{l.counted ? l.before : 'sin contar'}</td>
                    <td className="r">
                      <input className="input num" type="number" min={0} style={{ width: 90, textAlign: 'right' }} value={l.qty} aria-label={`Cantidad de ${l.name}`}
                        onChange={(e) => { const n = Math.max(0, Math.floor(Number(e.target.value) || 0)); setLines((ls) => ls.map((x) => (x.id === l.id ? { ...x, qty: n } : x))) }} />
                    </td>
                    {mode === 'receive' && (
                      <td className="r">
                        <div className="money-in-field">
                          <span aria-hidden>$</span>
                          <input className="input num" inputMode="decimal" style={{ width: 112, textAlign: 'right' }} value={l.costText} placeholder="sin costo"
                            aria-label={`Costo unitario de ${l.name}`} aria-invalid={!!l.costText.trim() && cost === null}
                            onChange={(e) => { const v = e.target.value; setLines((ls) => ls.map((x) => (x.id === l.id ? { ...x, costText: v } : x))) }} />
                        </div>
                      </td>
                    )}
                    <td className="r">
                      <button className="btn sm" onClick={() => setLines((ls) => ls.map((x) => (x.id === l.id ? { ...x, qty: Math.max(0, x.qty - 1) } : x)))} aria-label="Restar uno">−</button>{' '}
                      <button className="btn sm" onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))} aria-label="Quitar de la lista">Quitar</button>
                    </td>
                  </tr>
                  {rise !== null && (
                    <tr className="subrow"><td colSpan={6}>
                      <span className="badge b-low">El costo subió {rise}%{margin !== null ? ` · con el precio actual el margen queda en ${margin}%` : ''}: revisá el precio de venta</span>
                    </td></tr>
                  )}
                  </Fragment>)
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted" style={{ marginTop: 12, fontSize: 12.5 }}>{lines.length} productos · {units.toLocaleString('es-AR')} unidades{mode === 'receive' && total > 0 ? <> · compra <b className="num" style={{ color: 'var(--ink)' }}>{formatMoney(total)}</b></> : ''}. {c.note}</p>
      </div>

      <PickProductModal open={!!pick} onClose={() => setPick(null)} onPick={(p) => void onPicked(p)}
        onPickCatalog={(h) => { const bc = pick?.barcode ?? null; setPick(null); void adopt(h, bc) }} barcode={pick?.barcode ?? null} initialQuery={pick?.query ?? ''}
        onCreate={(typed) => { const barcode = pick?.barcode ?? ''; setPick(null); setCreate({ ean: barcode, name: barcode ? '' : typed }) }} />
      <CatalogChoiceModal code={choose?.code ?? null} hits={choose?.hits ?? []} onClose={() => setChoose(null)} onPick={(h) => void adopt(h)}
        onOther={() => { const c = choose; setChoose(null); if (c) setPick(isBarcode(c.code) ? { barcode: c.code, query: '' } : { barcode: null, query: c.code }) }} />
      {report && <PurchaseReportModal report={report} onClose={() => setReport(null)} />}
      <NewProductModal open={!!create} onClose={() => setCreate(null)} onCreated={onCreated} defaults={create ?? undefined} />
    </div>
  )
}

export const CountPage = () => <ScanPage mode="count" />
export const ReceivePage = () => <ScanPage mode="receive" />
