import { useMemo, useRef, useState } from 'react'
import { decodeCsv, parseCsv } from '@/domain/csv'
import {
  buildRows, canComposeName, chunk, detectColumns, FIELD_LABELS, FIELD_ORDER, hasError, normHeader, summarize, toPayload,
  type Cell, type Mapping,
} from '@/domain/import-products'
import { friendlyError } from '@/lib/errors'
import { newKey } from '@/lib/idempotency'
import { formatMoney, toCents } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { useToast } from '@/ui/Toast'
import { ensureSupplier, importProducts, type ImportResult } from './api'
import { useDictionary, useRefreshStock, useSuppliers } from './hooks'

// Tandas chicas: cada llamada tiene que terminar rápido aunque la lista tenga decenas de miles de productos.
const CHUNK = 300

type Step = 'pick' | 'review' | 'running' | 'done'
const NEW = '__new'

export function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast()
  const refresh = useRefreshStock()
  const { data: suppliers = [] } = useSuppliers()
  const { data: dictionary = [] } = useDictionary()
  const fileRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>('pick')
  const [fileName, setFileName] = useState('')
  const [sheet, setSheet] = useState<Cell[][]>([])
  const [headerRow, setHeaderRow] = useState(-1)
  const [mapping, setMapping] = useState<Mapping | null>(null)
  const [guessed, setGuessed] = useState(false)
  const [updatePrices, setUpdatePrices] = useState(true)
  const [namePrefix, setNamePrefix] = useState('')
  /** '' = sin proveedor · NEW = uno nuevo (se escribe el nombre) · si no, el id */
  const [supplierId, setSupplierId] = useState('')
  const [newSupplier, setNewSupplier] = useState('')
  const [priceIsCost, setPriceIsCost] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [result, setResult] = useState<ImportResult | null>(null)
  const [runKeys] = useState(() => new Map<number, string>())

  // Lista de un proveedor: la columna "Precio" es lo que cobra el proveedor (costo), no el precio de venta.
  const effective = useMemo<Mapping | null>(
    () => (mapping && priceIsCost ? { ...mapping, cost: mapping.price ?? mapping.cost, price: null } : mapping),
    [mapping, priceIsCost],
  )
  const dictionaryNames = useMemo(() => new Set(dictionary.map((d) => normHeader(d.name))), [dictionary])
  const parsed = useMemo(
    () => (effective ? buildRows(sheet, headerRow, effective, { namePrefix, dictionary: dictionaryNames }) : []),
    [sheet, headerRow, effective, namePrefix, dictionaryNames],
  )
  const sum = useMemo(() => summarize(parsed), [parsed])
  const width = Math.max(0, ...sheet.slice(0, 20).map((r) => r.length))
  const columnLabel = (i: number) => {
    const h = headerRow >= 0 ? String(sheet[headerRow]?.[i] ?? '').trim() : ''
    return `Columna ${i + 1}${h ? ` · ${h}` : ''}`
  }

  function reset() {
    setStep('pick'); setNamePrefix(''); setSupplierId(''); setNewSupplier(''); setPriceIsCost(false); setFileName(''); setSheet([]); setMapping(null); setError(''); setResult(null); setProgress({ done: 0, total: 0 }); runKeys.clear()
    if (fileRef.current) fileRef.current.value = ''
  }
  const close = () => { if (step !== 'running') { reset(); onClose() } }

  async function onFile(file: File | undefined) {
    if (!file) return
    setError('')
    const isCsv = /\.(csv|txt)$/i.test(file.name)
    if (!isCsv && !/\.xlsx$/i.test(file.name)) {
      setError('Leemos archivos .xlsx o .csv. Si tu planilla es .xls, abrila en Excel y guardala como “Libro de Excel (.xlsx)”.')
      return
    }
    try {
      let rows: Cell[][]
      if (isCsv) rows = parseCsv(decodeCsv(await file.arrayBuffer()))
      else {
        const { readSheet } = await import('read-excel-file/browser')
        rows = (await readSheet(file)) as Cell[][]
      }
      if (!rows.length) { setError('La planilla está vacía.'); return }
      const d = detectColumns(rows)
      setSheet(rows); setHeaderRow(d.headerRow); setMapping(d.mapping); setGuessed(d.guessed); setFileName(file.name); setStep('review')
    } catch (e) {
      setError(`No pudimos leer el archivo: ${friendlyError(e)}`)
    }
  }

  async function run() {
    const payload = toPayload(parsed)
    if (!payload.length) return
    const tandas = chunk(payload, CHUNK)
    setStep('running')
    setProgress({ done: 0, total: payload.length })
    const acc: ImportResult = { created: 0, updated: 0, unchanged: 0, without_price: 0, errors: [] }
    try {
      let supplier: string | null = supplierId && supplierId !== NEW ? supplierId : null
      if (supplierId === NEW) supplier = await ensureSupplier(newSupplier)
      for (let i = 0; i < tandas.length; i++) {
        // La clave de cada tanda se guarda: si se reintenta, el servidor no la repite.
        if (!runKeys.has(i)) runKeys.set(i, newKey())
        const r = await importProducts(runKeys.get(i)!, tandas[i]!, updatePrices, supplier)
        acc.created += r.created; acc.updated += r.updated; acc.unchanged += r.unchanged
        acc.without_price += r.without_price; acc.errors.push(...r.errors)
        setProgress({ done: Math.min((i + 1) * CHUNK, payload.length), total: payload.length })
        if (i % 10 === 9) refresh()
      }
      setResult(acc); setStep('done'); refresh()
      toast(`Se cargaron ${acc.created} productos nuevos`)
    } catch (e) {
      setError(`Se cortó la carga: ${friendlyError(e)}. Podés volver a tocar “Importar”: lo que ya se cargó no se repite.`)
      setStep('review')
      refresh()
    }
  }

  const needMapping = mapping && mapping.name === null && !canComposeName(mapping)

  return (
    <Modal open={open} onClose={close} size="lg" title="Importar productos desde Excel o CSV" sub="El sistema revisa cada fila antes de guardar"
      footer={
        step === 'review' ? (
          <>
            <button className="btn" onClick={reset}>Elegir otro archivo</button>
            <button className="btn primary" disabled={!sum.ok || !!needMapping || (supplierId === NEW && !newSupplier.trim())} onClick={() => void run()}>Importar {sum.ok.toLocaleString('es-AR')} productos</button>
          </>
        ) : step === 'done' ? <button className="btn primary" onClick={close}>Listo</button>
          : step === 'pick' ? <button className="btn" onClick={close}>Cancelar</button> : undefined
      }>
      {step === 'pick' && (
        <>
          <div className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void onFile(e.dataTransfer.files[0]) }}>
            <b>Arrastrá acá tu planilla (Excel o CSV)</b>o elegí el archivo
            <div style={{ marginTop: 14 }}>
              <button className="btn primary" onClick={() => fileRef.current?.click()}><Icon name="upload" />Elegir archivo</button>
              <input ref={fileRef} type="file" accept=".xlsx,.csv,.txt" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
            </div>
          </div>
          <p className="hint">La planilla necesita al menos el nombre del producto y el precio. Si tiene marca, costo, estantería o cantidad, también se cargan. Si tiene una columna “Diccionario” con el nombre de la entrada, el producto recibe su código (CE-001…); si no, queda sin clasificar y lo clasificás después desde Stock. Si es la lista de un proveedor, elegilo abajo y después podés filtrar por él. Se puede importar más de una vez: los productos que ya existen se actualizan, no se duplican.</p>
          {error && <p className="err" role="alert">{error}</p>}
        </>
      )}

      {step === 'review' && mapping && (
        <>
          <div className="callout info" style={{ marginBottom: 12 }}>
            <Icon name="check" />
            <div><b>Leímos {sum.total.toLocaleString('es-AR')} filas de “{fileName}”.</b> {sum.ok.toLocaleString('es-AR')} se pueden cargar{sum.errors ? `, ${sum.errors} necesitan atención y no se van a cargar` : ''}{sum.warnings ? `. ${sum.warnings} con avisos` : ''}.</div>
          </div>
          {guessed && <div className="callout warn" style={{ marginBottom: 12 }}><Icon name="alert" /><div>No encontramos títulos de columnas. Supusimos que la primera columna es el producto y la segunda el precio. Revisalo abajo.</div></div>}
          <details open={guessed || !!needMapping} style={{ marginBottom: 12 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>Qué columna es cada dato</summary>
            <div className="fgrid" style={{ marginTop: 10 }}>
              {FIELD_ORDER.map((f) => (
                <div key={f}>
                  <label className="f" htmlFor={`map-${f}`}>{FIELD_LABELS[f]}</label>
                  <select id={`map-${f}`} className="input" value={mapping[f] ?? ''} onChange={(e) => setMapping({ ...mapping, [f]: e.target.value === '' ? null : Number(e.target.value) })}>
                    <option value="">No viene en la planilla</option>
                    {Array.from({ length: width }, (_, i) => <option key={i} value={i}>{columnLabel(i)}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </details>
          {canComposeName(mapping) && (
            <div style={{ marginBottom: 12 }}>
              <div className="callout info" style={{ marginBottom: 8 }}><Icon name="check" /><div>La planilla no tiene nombre: lo armamos con código, tipo, vehículo y medida. Cada código con su medida es un producto distinto.</div></div>
              <label className="f" htmlFor="name-prefix">Texto delante del tipo (opcional)</label>
              <input id="name-prefix" className="input" value={namePrefix} onChange={(e) => setNamePrefix(e.target.value)} placeholder="Ej.: Cojinete de" />
            </div>
          )}
          <div className="fgrid" style={{ marginBottom: 12 }}>
            <div>
              <label className="f" htmlFor="imp-sup">Proveedor de esta lista</label>
              <select id="imp-sup" className="input" value={supplierId} onChange={(e) => { setSupplierId(e.target.value); setPriceIsCost(e.target.value !== '') }}>
                <option value="">Ninguno (stock propio)</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                <option value={NEW}>+ Proveedor nuevo…</option>
              </select>
            </div>
            {supplierId === NEW && (
              <div>
                <label className="f" htmlFor="imp-newsup">Nombre del proveedor</label>
                <input id="imp-newsup" className="input" value={newSupplier} onChange={(e) => setNewSupplier(e.target.value)} placeholder="Ej.: Arcore" />
              </div>
            )}
          </div>
          {supplierId !== '' && (
            <label className="row" style={{ gap: 8, marginBottom: 12 }}>
              <input type="checkbox" checked={priceIsCost} onChange={(e) => setPriceIsCost(e.target.checked)} />
              El precio de la lista es lo que cobra el proveedor (se carga como costo; el precio de venta queda para definir)
            </label>
          )}
          <label className="row" style={{ gap: 8, marginBottom: 12 }}>
            <input type="checkbox" checked={updatePrices} onChange={(e) => setUpdatePrices(e.target.checked)} />
            Si el producto ya existe, actualizar su precio con el de la planilla
          </label>
          {error && <p className="err" role="alert">{error}</p>}
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Fila</th><th>Producto</th><th>Marca</th><th>Código</th><th className="r">{priceIsCost ? 'Costo' : 'Precio'}</th><th>Revisión</th></tr></thead>
              <tbody>
                {parsed.slice(0, 100).map((r) => (
                  <tr key={r.row}>
                    <td className="num muted">{r.row}</td>
                    <td><span className="pname">{r.name || '—'}</span></td>
                    <td>{r.brand ?? '—'}</td>
                    <td className="mono">{r.internal_ref ?? '—'}</td>
                    <td className="r num">{(priceIsCost ? r.cost : r.price) === null ? '—' : formatMoney(toCents((priceIsCost ? r.cost : r.price)!))}</td>
                    <td>
                      {r.issues.length === 0 ? <span className="badge b-ok">Listo para cargar</span>
                        : r.issues.map((i, k) => <span key={k} className={`badge ${i.level === 'error' ? 'b-out' : 'b-low'}`} style={{ marginRight: 4 }}>{i.message}</span>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {parsed.length > 100 && <p className="hint">Se muestran las primeras 100 filas. {sum.errors ? `Hay ${sum.errors} filas con error en total: ${parsed.filter(hasError).slice(0, 5).map((r) => `fila ${r.row}`).join(', ')}…` : 'Todas se revisan al importar.'}</p>}
        </>
      )}

      {step === 'running' && (
        <div style={{ padding: '20px 0' }}>
          <p><b>Importando…</b> {progress.done.toLocaleString('es-AR')} de {progress.total.toLocaleString('es-AR')}</p>
          <div className="pbar" style={{ marginTop: 10 }}><i style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} /></div>
          <p className="hint">No cierres esta ventana hasta que termine.</p>
        </div>
      )}

      {step === 'done' && result && (
        <>
          <div className="okbar"><Icon name="check" /><span>Importación terminada</span></div>
          <div className="kv">
            <div><small>Productos nuevos</small><b className="num">{result.created.toLocaleString('es-AR')}</b></div>
            <div><small>Actualizados</small><b className="num">{result.updated.toLocaleString('es-AR')}</b></div>
            <div><small>Sin cambios</small><b className="num">{result.unchanged.toLocaleString('es-AR')}</b></div>
            <div><small>Con error</small><b className="num">{result.errors.length.toLocaleString('es-AR')}</b></div>
          </div>
          {result.without_price > 0 && <div className="callout warn"><Icon name="alert" /><div>{result.without_price.toLocaleString('es-AR')} productos quedaron sin precio de venta ($ 0). Los podés completar desde Stock.{priceIsCost ? ' El costo sí quedó cargado.' : ''}</div></div>}
          {result.errors.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <b style={{ fontSize: 13 }}>Filas que no se cargaron</b>
              <div className="list">{result.errors.slice(0, 20).map((e, i) => <div key={i} className="li"><div className="t"><b>Fila {e.row}</b><span>{e.message}</span></div></div>)}</div>
            </div>
          )}
          <p className="hint" style={{ marginTop: 14 }}>Siguiente paso: clasificá los productos en el diccionario para que tengan código, imprimí las etiquetas desde Stock y empezá a contar el depósito en “Contar stock”.</p>
        </>
      )}
    </Modal>
  )
}
