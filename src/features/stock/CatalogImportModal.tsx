import { useMemo, useRef, useState } from 'react'
import { parseCatalog, toCatalogPayload, type CatalogRead } from '@/domain/catalog-import'
import { decodeCsv, parseCsv } from '@/domain/csv'
import { chunk, type Cell } from '@/domain/import-products'
import { friendlyError } from '@/lib/errors'
import { newKey } from '@/lib/idempotency'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { useToast } from '@/ui/Toast'
import { ensureSupplier, importCatalog, type CatalogImportResult } from './api'
import { useRefreshStock, useSuppliers } from './hooks'

// Tandas grandes: la base las carga de un tirón (una lista de proveedor tiene decenas de miles de filas).
const CHUNK = 1000

type Step = 'pick' | 'review' | 'running' | 'done'

export function CatalogImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast()
  const refresh = useRefreshStock()
  const { data: suppliers = [] } = useSuppliers()
  const fileRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>('pick')
  const [fileName, setFileName] = useState('')
  const [read, setRead] = useState<CatalogRead | null>(null)
  const [supplier, setSupplier] = useState('')
  const [error, setError] = useState('')
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [result, setResult] = useState<CatalogImportResult | null>(null)
  const [runKeys] = useState(() => new Map<number, string>())

  const stats = useMemo(() => {
    if (!read) return null
    return {
      withEan: read.items.filter((i) => i.ean).length,
      noPrice: read.items.filter((i) => i.cost === null).length,
    }
  }, [read])

  function reset() {
    setStep('pick'); setFileName(''); setRead(null); setSupplier(''); setError(''); setResult(null); setProgress({ done: 0, total: 0 }); runKeys.clear()
    if (fileRef.current) fileRef.current.value = ''
  }
  const close = () => { if (step !== 'running') { reset(); onClose() } }

  async function onFile(file: File | undefined) {
    if (!file) return
    setError('')
    const isCsv = /\.(csv|txt)$/i.test(file.name)
    if (!isCsv && !/\.xlsx$/i.test(file.name)) { setError('Leemos archivos .xlsx o .csv.'); return }
    try {
      let rows: Cell[][]
      if (isCsv) rows = parseCsv(decodeCsv(await file.arrayBuffer()))
      else {
        const { readSheet } = await import('read-excel-file/browser')
        rows = (await readSheet(file)) as Cell[][]
      }
      if (!rows.length) { setError('La planilla está vacía.'); return }
      const r = parseCatalog(rows)
      if (!r.items.length) { setError('No encontramos productos con código y nombre en el archivo.'); return }
      setRead(r); setSupplier(r.supplier ?? ''); setFileName(file.name); setStep('review')
    } catch (e) {
      setError(`No pudimos leer el archivo: ${friendlyError(e)}`)
    }
  }

  async function run() {
    if (!read || !supplier.trim()) return
    const tandas = chunk(toCatalogPayload(read.items), CHUNK)
    setStep('running')
    setProgress({ done: 0, total: read.items.length })
    const acc: CatalogImportResult = { created: 0, updated: 0, unchanged: 0, errors: [] }
    try {
      const supplierId = await ensureSupplier(supplier)
      for (let i = 0; i < tandas.length; i++) {
        // La clave de cada tanda se guarda: si se reintenta, el servidor no la repite.
        if (!runKeys.has(i)) runKeys.set(i, newKey())
        const r = await importCatalog(runKeys.get(i)!, supplierId, tandas[i]!)
        acc.created += r.created; acc.updated += r.updated; acc.unchanged += r.unchanged; acc.errors.push(...r.errors)
        setProgress({ done: Math.min((i + 1) * CHUNK, read.items.length), total: read.items.length })
      }
      setResult(acc); setStep('done'); refresh()
      toast(`Catálogo de ${supplier.trim()} cargado`)
    } catch (e) {
      setError(`Se cortó la carga: ${friendlyError(e)}. Podés volver a tocar “Cargar”: lo que ya se cargó no se repite.`)
      setStep('review')
    }
  }

  return (
    <Modal open={open} onClose={close} size="lg" title="Cargar catálogo de un proveedor" sub="Para reconocer sus productos al escanear. No suma stock."
      footer={
        step === 'review' ? (
          <>
            <button className="btn" onClick={reset}>Elegir otro archivo</button>
            <button className="btn primary" disabled={!supplier.trim()} onClick={() => void run()}>Cargar {read?.items.length.toLocaleString('es-AR')} productos</button>
          </>
        ) : step === 'done' ? <button className="btn primary" onClick={close}>Listo</button>
          : step === 'pick' ? <button className="btn" onClick={close}>Cancelar</button> : undefined
      }>
      {step === 'pick' && (
        <>
          <div className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void onFile(e.dataTransfer.files[0]) }}>
            <b>Arrastrá acá la lista del proveedor (CSV o Excel)</b>o elegí el archivo
            <div style={{ marginTop: 14 }}>
              <button className="btn primary" onClick={() => fileRef.current?.click()}><Icon name="upload" />Elegir archivo</button>
              <input ref={fileRef} type="file" accept=".xlsx,.csv,.txt" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
            </div>
          </div>
          <p className="hint">Reconocemos solas las listas de Bramco, Andretich y RSF. Con otra planilla, necesitamos columnas de código, nombre y precio. El precio de lista se guarda como costo, sin IVA. Si una pieza está en varios proveedores, al escanearla vas a elegir de cuál se carga. Se puede volver a cargar la misma lista: no se duplica.</p>
          {error && <p className="err" role="alert">{error}</p>}
        </>
      )}

      {step === 'review' && read && stats && (
        <>
          <div className="callout info" style={{ marginBottom: 12 }}>
            <Icon name="check" />
            <div>
              <b>Leímos {read.items.length.toLocaleString('es-AR')} productos de “{fileName}”.</b>{' '}
              {read.preset === 'generic' ? 'No reconocimos el formato: usamos las columnas que encontramos.' : `Es una lista de ${read.supplier}.`}{' '}
              {stats.withEan.toLocaleString('es-AR')} traen código de barras y {stats.noPrice.toLocaleString('es-AR')} no traen precio.
              {read.skipped.length ? ` ${read.skipped.length.toLocaleString('es-AR')} filas no se cargan (${read.skipped[0]!.message}, fila ${read.skipped[0]!.row}…).` : ''}
            </div>
          </div>
          <label className="f" htmlFor="cat-sup">Proveedor de esta lista</label>
          <input id="cat-sup" className="input" list="cat-sup-list" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Ej.: Arcore" />
          <datalist id="cat-sup-list">{suppliers.map((s) => <option key={s.id} value={s.name} />)}</datalist>
          {error && <p className="err" role="alert">{error}</p>}
          <div className="tbl-wrap" style={{ marginTop: 12 }}>
            <table className="tbl">
              <thead><tr><th>Fila</th><th>Producto</th><th>Marca</th><th>Código</th><th>Código de barras</th><th className="r">Precio de lista</th></tr></thead>
              <tbody>
                {read.items.slice(0, 20).map((r) => (
                  <tr key={r.row}>
                    <td className="num muted">{r.row}</td>
                    <td><span className="pname">{r.name}</span></td>
                    <td>{r.brand ?? '—'}</td>
                    <td className="mono">{r.code}</td>
                    <td className="mono">{r.ean ?? '—'}</td>
                    <td className="r num">{r.cost === null ? '—' : r.cost.toLocaleString('es-AR', { style: 'currency', currency: 'ARS' })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">Se muestran las primeras 20 filas.</p>
        </>
      )}

      {step === 'running' && (
        <div style={{ padding: '20px 0' }}>
          <p><b>Cargando…</b> {progress.done.toLocaleString('es-AR')} de {progress.total.toLocaleString('es-AR')}</p>
          <div className="pbar" style={{ marginTop: 10 }}><i style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} /></div>
          <p className="hint">No cierres esta ventana hasta que termine.</p>
        </div>
      )}

      {step === 'done' && result && (
        <>
          <div className="okbar"><Icon name="check" /><span>Catálogo cargado</span></div>
          <div className="kv">
            <div><small>Nuevos</small><b className="num">{result.created.toLocaleString('es-AR')}</b></div>
            <div><small>Actualizados</small><b className="num">{result.updated.toLocaleString('es-AR')}</b></div>
            <div><small>Sin cambios</small><b className="num">{result.unchanged.toLocaleString('es-AR')}</b></div>
            <div><small>Con error</small><b className="num">{result.errors.length.toLocaleString('es-AR')}</b></div>
          </div>
          <p className="hint" style={{ marginTop: 14 }}>Ya podés escanear: cuando el código esté en este catálogo, el sistema te dice de qué proveedor es.</p>
        </>
      )}
    </Modal>
  )
}
