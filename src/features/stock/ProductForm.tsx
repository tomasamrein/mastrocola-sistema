import { useMemo, useState, type FormEvent } from 'react'
import { COMMON_MEASURES, formatMeasure } from '@/domain/product-attrs'
import { formatMoney, fromCents, marginPct, parseMoney } from '@/lib/money'
import type { Category, DictionaryEntry, ProductFull, ProductInput, Shelf, Supplier } from './api'

const toField = (v: number | null | undefined) => (v ? String(v).replace('.', ',') : '')

interface Props {
  initial: ProductFull | null
  /** valores de partida al crear (ej.: el código de barras escaneado) */
  defaults?: { ean?: string; name?: string; stock?: number; dictionary?: string }
  shelves: Shelf[]
  suppliers: Supplier[]
  dictionary: DictionaryEntry[]
  categories: Category[]
  busy: boolean
  submitLabel: string
  /** solo al crear: cantidad que hay hoy en el depósito */
  askStock?: boolean
  onSubmit: (input: ProductInput, initialStock: number | null) => void
  onCancel: () => void
  formId: string
}

export function ProductForm({ initial, defaults, shelves, suppliers, dictionary, categories, busy, submitLabel, askStock, onSubmit, onCancel, formId }: Props) {
  const [name, setName] = useState(initial?.name ?? defaults?.name ?? '')
  const [brand, setBrand] = useState(initial?.brand ?? '')
  const [shelf, setShelf] = useState(initial?.shelf ?? '')
  const [ean, setEan] = useState(initial?.ean ?? defaults?.ean ?? '')
  const [ref, setRef] = useState(initial?.internal_ref ?? '')
  const [min, setMin] = useState(String(initial?.min_stock ?? 0))
  const [cost, setCost] = useState(toField(initial?.cost))
  const [price, setPrice] = useState(toField(initial?.price))
  const [stock, setStock] = useState(defaults?.stock ? String(defaults.stock) : '')
  const [partType, setPartType] = useState(initial?.part_type ?? '')
  const [vehicle, setVehicle] = useState(initial?.vehicle ?? '')
  const [supplier, setSupplier] = useState(initial?.supplier_id ?? '')
  const [dict, setDict] = useState(initial?.dictionary_id ?? defaults?.dictionary ?? '')
  const [category, setCategory] = useState(initial?.category_id ?? '')
  const [measure, setMeasure] = useState(initial?.measure_mm == null ? '' : String(initial.measure_mm))
  const [equiv, setEquiv] = useState(initial?.equiv_code ?? '')
  const measures = useMemo(() => {
    const extra = initial?.measure_mm != null && !COMMON_MEASURES.includes(initial.measure_mm) ? [initial.measure_mm] : []
    return [...COMMON_MEASURES, ...extra]
  }, [initial])
  const [error, setError] = useState('')

  const margin = useMemo(() => {
    const c = parseMoney(cost)
    const p = parseMoney(price)
    if (!c || !p) return 'Cargá costo y precio para ver el margen.'
    if (p < c) return <span style={{ color: 'var(--bad)', fontWeight: 600 }}>El precio está por debajo del costo.</span>
    return <>Margen: <b>{Math.round(marginPct(p, c))}%</b> · ganás {formatMoney(p - c)} por unidad</>
  }, [cost, price])

  function submit(e: FormEvent) {
    e.preventDefault()
    const priceC = parseMoney(price || '0')
    const costC = parseMoney(cost || '0')
    const minN = Number(min || 0)
    const stockN = stock.trim() === '' ? null : Number(stock)
    if (!name.trim()) return setError('Falta el nombre del repuesto')
    if (priceC === null || priceC < 0) return setError('El precio de venta no es válido')
    if (costC === null || costC < 0) return setError('El costo no es válido')
    if (!Number.isInteger(minN) || minN < 0) return setError('El stock mínimo tiene que ser un número entero')
    if (stockN !== null && (!Number.isInteger(stockN) || stockN < 0)) return setError('La cantidad tiene que ser un número entero desde 0')
    setError('')
    onSubmit({ name: name.trim(), brand: brand.trim(), shelf, ean: ean.trim(), internal_ref: ref.trim(), min_stock: minN, cost: fromCents(costC), price: fromCents(priceC),
      part_type: partType.trim(), vehicle: vehicle.trim(), measure_mm: measure, equiv_code: equiv.trim(), supplier_id: supplier, dictionary_id: dict, category_id: category }, stockN)
  }

  return (
    <form id={formId} onSubmit={submit} noValidate>
      <label className="f" htmlFor={`${formId}-name`}>Nombre del repuesto</label>
      <input id={`${formId}-name`} className="input" data-autofocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Filtro de aceite Palio 1.4" />
      <div className="fgrid">
        <div>
          <label className="f" htmlFor={`${formId}-dict`}>Código propio / diccionario</label>
          {initial?.code ? (
            <input id={`${formId}-dict`} className="input" value={`${dictionary.find((d) => d.id === initial.dictionary_id)?.name ?? ''} · ${initial.code}`} disabled />
          ) : (
            <select id={`${formId}-dict`} className="input" value={dict} onChange={(e) => setDict(e.target.value)}>
              <option value="">Sin código propio (usa el del fabricante)</option>
              {dictionary.filter((d) => d.prefix !== 'MAS').map((d) => <option key={d.id} value={d.id}>{d.name} · {d.prefix}-</option>)}
            </select>
          )}
        </div>
        <div>
          <label className="f" htmlFor={`${formId}-sup`}>Proveedor</label>
          <select id={`${formId}-sup`} className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">Sin proveedor</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div>
          <label className="f" htmlFor={`${formId}-cat`}>Rubro</label>
          <select id={`${formId}-cat`} className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Sin rubro</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div><label className="f" htmlFor={`${formId}-brand`}>Marca</label><input id={`${formId}-brand`} className="input" value={brand} onChange={(e) => setBrand(e.target.value)} /></div>
        <div>
          <label className="f" htmlFor={`${formId}-shelf`}>Estantería</label>
          <select id={`${formId}-shelf`} className="input" value={shelf} onChange={(e) => setShelf(e.target.value)}>
            <option value="">Sin ubicación todavía</option>
            {shelves.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
          </select>
        </div>
        <div><label className="f" htmlFor={`${formId}-min`}>Stock mínimo (avisa al llegar)</label><input id={`${formId}-min`} className="input" type="number" min={0} value={min} onChange={(e) => setMin(e.target.value)} /></div>
        <div><label className="f" htmlFor={`${formId}-cost`}>Costo</label><input id={`${formId}-cost`} className="input" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="$" /></div>
        <div><label className="f" htmlFor={`${formId}-price`}>Precio de venta</label><input id={`${formId}-price`} className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="$" /></div>
        {askStock && (
          <div><label className="f" htmlFor={`${formId}-stock`}>Cantidad que hay hoy</label><input id={`${formId}-stock`} className="input" type="number" min={0} value={stock} onChange={(e) => setStock(e.target.value)} placeholder="Dejalo vacío si no lo contaste" /></div>
        )}
        <div><label className="f" htmlFor={`${formId}-ean`}>Código de barras del fabricante</label><input id={`${formId}-ean`} className="input" value={ean} onChange={(e) => setEan(e.target.value)} placeholder="Opcional" /></div>
        <div><label className="f" htmlFor={`${formId}-ref`}>Código interno</label><input id={`${formId}-ref`} className="input" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Opcional" /></div>
      </div>
      <details open={!!(initial?.part_type || initial?.vehicle || initial?.measure_mm != null || initial?.equiv_code)} style={{ marginTop: 12 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>Medida, vehículo y equivalencia (opcional)</summary>
        <div className="fgrid" style={{ marginTop: 10 }}>
          <div><label className="f" htmlFor={`${formId}-type`}>Tipo</label><input id={`${formId}-type`} className="input" value={partType} onChange={(e) => setPartType(e.target.value)} placeholder="Ej.: biela" /></div>
          <div><label className="f" htmlFor={`${formId}-veh`}>Vehículo o motor</label><input id={`${formId}-veh`} className="input" value={vehicle} onChange={(e) => setVehicle(e.target.value)} placeholder="Ej.: Renault 1.6 K4M" /></div>
          <div>
            <label className="f" htmlFor={`${formId}-mm`}>Medida</label>
            <select id={`${formId}-mm`} className="input" value={measure} onChange={(e) => setMeasure(e.target.value)}>
              <option value="">No aplica</option>
              {measures.map((m) => <option key={m} value={String(m)}>{formatMeasure(m)}</option>)}
            </select>
          </div>
          <div><label className="f" htmlFor={`${formId}-eq`}>Equivale a (código)</label><input id={`${formId}-eq`} className="input" value={equiv} onChange={(e) => setEquiv(e.target.value)} placeholder="Ej.: 10-873" /></div>
        </div>
      </details>
      <p className="hint">{margin}</p>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onCancel}>Cancelar</button>
        <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Guardando…' : submitLabel}</button>
      </div>
    </form>
  )
}
