import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { normalizeScan } from '@/domain/scan'
import { friendlyError } from '@/lib/errors'
import { formatMoney, marginPct, toCents } from '@/lib/money'
import { beep } from '@/lib/sound'
import { useDebounced } from '@/lib/useDebounced'
import { Icon } from '@/ui/icons'
import { useToast } from '@/ui/Toast'
import { searchProducts, type ProductRow, type SortKey, type StatusFilter, type StockFilters } from './api'
import { DeleteModal } from './DeleteModal'
import { AssignDictionaryModal, DictionaryModal, MoveShelfModal } from './DictionaryModal'
import { AssignCategoryModal } from './CategoryModals'
import { CatalogBrowser } from './CatalogBrowser'
import { CatalogImportModal } from './CatalogImportModal'
import { ImportModal } from './ImportModal'
import { LabelsModal } from './LabelsModal'
import { NewProductModal, ProductModal } from './ProductModal'
import { useCatalogCount, useDictionary, useProducts, useShelves, useSummary, useSuppliers } from './hooks'
import { StatusBadge } from './status'

const VALID_STATUS: StatusFilter[] = ['all', 'uncounted', 'out', 'low', 'alert', 'ok', 'archived', 'catalog']

export function StockPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const searchRef = useRef<HTMLInputElement>(null)

  const [q, setQ] = useState(() => params.get('q') ?? '')
  const [status, setStatus] = useState<StatusFilter>(() => {
    const s = params.get('estado') as StatusFilter | null
    return s && VALID_STATUS.includes(s) ? s : 'all'
  })
  const [shelf, setShelf] = useState(() => params.get('shelf') ?? '')
  const [sort, setSort] = useState<SortKey>('name')
  const [dir, setDir] = useState<'asc' | 'desc'>('asc')
  const [selected, setSelected] = useState<Map<string, ProductRow>>(new Map())
  const [openId, setOpenId] = useState<string | null>(null)
  const [supplier, setSupplier] = useState('')
  const [dictionaryId, setDictionaryId] = useState('')
  const [modal, setModal] = useState<null | 'nuevo' | 'importar' | 'catalogo' | 'etiquetas' | 'eliminar' | 'diccionario' | 'clasificar' | 'estanteria' | 'rubro'>(null)

  const inCatalog = status === 'catalog'
  const dq = useDebounced(q, 200)
  const filters = useMemo<StockFilters>(() => ({ q: normalizeScan(dq), status, shelf, supplier, dictionary: dictionaryId, sort, dir }), [dq, status, shelf, supplier, dictionaryId, sort, dir])
  const { data, isLoading, error, fetchNextPage, hasNextPage, isFetchingNextPage } = useProducts(filters, !inCatalog)
  const { data: summary } = useSummary()
  const { data: shelves = [] } = useShelves()
  const { data: suppliers = [] } = useSuppliers()
  const { data: dictionary = [] } = useDictionary()
  const { data: catalogCount } = useCatalogCount()

  const rows = useMemo(() => data?.pages.flatMap((p) => p.rows) ?? [], [data])
  const total = data?.pages[0]?.total ?? 0

  // Acciones que llegan por la dirección (desde Inicio) y atajos de búsqueda.
  useEffect(() => {
    const a = params.get('accion')
    if (a === 'importar' || a === 'nuevo') setModal(a)
    const ficha = params.get('ficha')
    if (ficha) setOpenId(ficha)
    if (params.get('buscar')) searchRef.current?.focus()
    if (params.has('accion') || params.has('buscar') || params.has('estado') || params.has('shelf') || params.has('q') || params.has('ficha')) setParams({}, { replace: true })
  }, [params, setParams])
  useEffect(() => { if (!params.get('accion')) searchRef.current?.focus() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Carga automática al llegar al final de la lista.
  const sentinel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const io = new IntersectionObserver((es) => {
      if (es[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) void fetchNextPage()
    }, { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  // Enter en el buscador: con un código escaneado abre el producto.
  async function onEnter() {
    const code = normalizeScan(q)
    if (!code) return
    try {
      const r = await searchProducts({ q: code, status: 'all', shelf: '', supplier: '', dictionary: '', sort: 'name', dir: 'asc' }, 0, 5)
      const hit = r.rows.find((x) => x.exact) ?? (r.rows.length === 1 ? r.rows[0] : undefined)
      if (hit) { beep(); setOpenId(hit.id); setQ('') }
      else if (!r.rows.length) toast(`No encontramos “${code}”`, 'warn')
    } catch (e) {
      toast(friendlyError(e), 'bad')
    }
  }

  const setSortKey = (k: SortKey) => {
    if (sort === k) setDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else { setSort(k); setDir('asc') }
  }
  const toggle = (p: ProductRow, on: boolean) =>
    setSelected((m) => { const n = new Map(m); if (on) n.set(p.id, p); else n.delete(p.id); return n })
  const allSelected = rows.length > 0 && rows.every((p) => selected.has(p.id))

  const th = (k: SortKey, label: string, cls = '') => (
    <th className={`sortable ${cls}`} aria-sort={sort === k ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => setSortKey(k)} style={{ all: 'unset', cursor: 'pointer' }}>
        {label}{sort === k && <span className="ar">{dir === 'asc' ? '↑' : '↓'}</span>}
      </button>
    </th>
  )

  const chips: [StatusFilter, string, number | undefined][] = [
    ['all', 'Todos', summary?.total],
    ['uncounted', 'Sin contar', summary?.uncounted],
    ['low', 'Stock bajo', summary?.low_count],
    ['out', 'Sin stock', summary?.out_count],
    ['catalog', 'Catálogo', catalogCount],
    ['archived', 'Archivados', undefined],
  ]

  return (
    <div className="page in">
      <p className="lead">Todo lo que hay en el depósito, con su código de barras y su lugar. Escribí o escaneá para encontrar un repuesto.</p>
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <div className="sfield" style={{ flex: 1, minWidth: 230 }}>
            <Icon name="search" />
            <input ref={searchRef} className="input" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!inCatalog) void onEnter() } }}
              placeholder={inCatalog ? 'Buscar en las listas por nombre, marca, código o código de barras' : 'Buscar por nombre, marca, código (propio, de fábrica o del proveedor) o estantería'} autoComplete="off" aria-label="Buscar repuesto" />
          </div>
          {!inCatalog && <select className="input" style={{ width: 'auto' }} value={shelf} onChange={(e) => setShelf(e.target.value)} aria-label="Filtrar por estantería">
            <option value="">Todas las estanterías</option>
            <option value="-">Sin ubicación</option>
            {shelves.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
          </select>}
          {!inCatalog && <select className="input" style={{ width: 'auto' }} value={dictionaryId} onChange={(e) => setDictionaryId(e.target.value)} aria-label="Filtrar por diccionario">
            <option value="">Todo el diccionario</option>
            <option value="-">Sin clasificar</option>
            {dictionary.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.products.toLocaleString('es-AR')})</option>)}
          </select>}
          <select className="input" style={{ width: 'auto' }} value={supplier} onChange={(e) => setSupplier(e.target.value)} aria-label="Filtrar por proveedor">
            <option value="">Todos los proveedores</option>
            {!inCatalog && <option value="-">Sin proveedor</option>}
            {suppliers.map((s) => <option key={s.id} value={s.id}>{inCatalog ? s.name : `${s.name} (${s.products.toLocaleString('es-AR')})`}</option>)}
          </select>
          <button className="btn" onClick={() => navigate('/stock/pedido')}><Icon name="truck" />Pedido sugerido</button>
          <button className="btn" onClick={() => setModal('catalogo')}><Icon name="upload" />Catálogo de proveedor</button>
          <button className="btn" onClick={() => setModal('importar')}><Icon name="upload" />Importar Excel</button>
          <button className="btn primary" onClick={() => setModal('nuevo')}><Icon name="plus" />Nuevo producto</button>
        </div>
        <div className="row" style={{ marginBottom: 8 }}>
          <div className="chips">
            {chips.map(([k, l, n]) => (
              <button key={k} className="chip" aria-pressed={status === k} onClick={() => { setStatus(k); if (k === 'catalog' && supplier === '-') setSupplier('') }}>{l}{k !== 'archived' && <span className="n">{n ?? '…'}</span>}</button>
            ))}
          </div>
          <span className="sp" />
          <button className="btn sm" onClick={() => setModal('diccionario')}><Icon name="tag" />Diccionario</button>
          <button className="btn sm" onClick={() => navigate('/stock/codigos')}><Icon name="scan" />Cargar códigos de barras</button>
          <button className="btn sm" onClick={() => navigate('/stock/conteo')}><Icon name="scan" />Contar stock</button>
          <button className="btn sm" onClick={() => navigate('/stock/ingreso')}><Icon name="plus" />Ingreso masivo</button>
          <button className="btn sm" onClick={() => setModal('etiquetas')} disabled={!total || inCatalog}><Icon name="tag" />Etiquetas{selected.size ? ` (${selected.size})` : ''}</button>
          {selected.size > 0 && <button className="btn sm" onClick={() => setModal('clasificar')}>Clasificar ({selected.size})</button>}
          {selected.size > 0 && <button className="btn sm" onClick={() => setModal('estanteria')}>Mover a estantería ({selected.size})</button>}
          {selected.size > 0 && <button className="btn sm" onClick={() => setModal('rubro')}>Rubro ({selected.size})</button>}
          {selected.size > 0 && <button className="btn sm danger" onClick={() => setModal('eliminar')}>Eliminar ({selected.size})</button>}
        </div>

        {error && <div className="callout bad" style={{ margin: '10px 0' }}><Icon name="alert" /><div>{friendlyError(error)}</div></div>}

        {inCatalog ? <CatalogBrowser q={dq} supplierId={supplier} onOpenProduct={setOpenId} /> : <>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th style={{ width: 34 }}>
                  <input type="checkbox" aria-label="Seleccionar los que se ven" checked={allSelected}
                    onChange={(e) => setSelected((m) => { const n = new Map(m); rows.forEach((p) => (e.target.checked ? n.set(p.id, p) : n.delete(p.id))); return n })} />
                </th>
                {th('code', 'Código', 'hs')}{th('name', 'Producto')}{th('shelf', 'Lugar')}{th('stock', 'Stock', 'r')}
                <th className="r hs">Mín.</th>{th('price', 'Precio', 'r')}{th('margin', 'Margen', 'r hs')}{th('status', 'Estado')}
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} data-a tabIndex={0} onClick={() => setOpenId(p.id)} onKeyDown={(e) => { if (e.key === 'Enter') setOpenId(p.id) }}>
                  <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Elegir ${p.name}`} checked={selected.has(p.id)} onChange={(e) => toggle(p, e.target.checked)} /></td>
                  <td className="hs">{p.code ? <span className="tag">{p.code}</span> : <span className="muted" title="Sin clasificar en el diccionario">—</span>}</td>
                  <td><span className="pname">{p.name}</span><span className="psub">{[p.brand, p.internal_ref, p.supplier].filter(Boolean).join(' · ') || '—'}</span></td>
                  <td>{p.shelf ? <span className="tag">{p.shelf}</span> : <span className="muted">—</span>}</td>
                  <td className="r num"><b>{p.counted ? p.stock : '—'}</b></td>
                  <td className="r num muted hs">{p.min_stock}</td>
                  <td className="r num">{formatMoney(toCents(p.price))}</td>
                  <td className="r num muted hs">{p.cost > 0 && p.price > 0 ? `${Math.round(marginPct(toCents(p.price), toCents(p.cost)))}%` : '—'}</td>
                  <td>{!p.active ? <span className="badge b-mute">Archivado</span> : !p.stocked ? <span className="badge b-mute">Catálogo</span> : <StatusBadge status={p.status} />}</td>
                </tr>
              ))}
              {!rows.length && !isLoading && (
                <tr><td colSpan={9}>
                  <div className="empty">
                    {summary && summary.total === 0
                      ? <><b>Todavía no hay productos</b>Importá la planilla de Excel o creá el primero.</>
                      : <><b>{status === 'archived' ? 'No hay productos archivados' : 'No hay productos con ese filtro'}</b>{status === 'archived' ? 'Acá aparecen los productos que eliminaste y tenían historial.' : 'Probá con otra búsqueda o limpiá los filtros.'}</>}
                  </div>
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div ref={sentinel} />
        <div className="row muted" style={{ marginTop: 12, fontSize: 12.5 }}>
          <span aria-live="polite">{isLoading ? 'Cargando…' : `${rows.length.toLocaleString('es-AR')} de ${total.toLocaleString('es-AR')} productos`}{isFetchingNextPage ? ' · cargando más…' : ''}</span>
          {hasNextPage && !isFetchingNextPage && <button className="btn sm" onClick={() => void fetchNextPage()}>Ver más</button>}
          <span className="sp" />
          {summary && summary.value_cost > 0 && <span>Valor del stock: <b className="num" style={{ color: 'var(--ink)' }}>{formatMoney(toCents(summary.value_cost))}</b> a costo</span>}
        </div>
        </>}
      </div>

      <ProductModal key={openId ?? 'none'} id={openId} onClose={() => setOpenId(null)} onDeleted={(id) => setSelected((m) => { const n = new Map(m); n.delete(id); return n })} />
      <DeleteModal open={modal === 'eliminar'} onClose={() => setModal(null)} items={[...selected.values()]} onDone={() => setSelected(new Map())} />
      <NewProductModal open={modal === 'nuevo'} onClose={() => setModal(null)} onCreated={(p) => setOpenId(p.id)} />
      <DictionaryModal open={modal === 'diccionario'} onClose={() => setModal(null)} />
      <AssignDictionaryModal open={modal === 'clasificar'} onClose={() => setModal(null)} items={[...selected.values()]} onDone={() => setSelected(new Map())} />
      <AssignCategoryModal open={modal === 'rubro'} onClose={() => setModal(null)} items={[...selected.values()]} onDone={() => setSelected(new Map())} />
      <MoveShelfModal open={modal === 'estanteria'} onClose={() => setModal(null)} items={[...selected.values()]} onDone={() => setSelected(new Map())} />
      <ImportModal open={modal === 'importar'} onClose={() => setModal(null)} />
      <CatalogImportModal open={modal === 'catalogo'} onClose={() => setModal(null)} />
      <LabelsModal open={modal === 'etiquetas'} onClose={() => setModal(null)} selected={[...selected.values()]} filters={filters} />
    </div>
  )
}
