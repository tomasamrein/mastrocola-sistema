import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { countDiffs, groupByAisle, shelfLevel } from '@/domain/shelves'
import { friendlyError } from '@/lib/errors'
import { newKey } from '@/lib/idempotency'
import { formatMoney, toCents } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { usePrint } from '@/ui/Print'
import { useToast } from '@/ui/Toast'
import { adjustStock, moveProductsToShelf, type ProductRow, type StockFilters } from '../stock/api'
import { useProducts, useRefreshStock, useShelfOverview, useShelves, useSummary } from '../stock/hooks'
import { ProductModal } from '../stock/ProductModal'
import { StatusBadge } from '../stock/status'

const n = (v: number) => v.toLocaleString('es-AR')

export function DepositoPage() {
  const navigate = useNavigate()
  const { data: overview = [], isLoading, error } = useShelfOverview()
  const { data: summary } = useSummary()
  const [sel, setSel] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [counting, setCounting] = useState(false)
  const [moving, setMoving] = useState<ProductRow | null>(null)
  const print = usePrint()

  const groups = useMemo(() => groupByAisle(overview), [overview])
  const unplaced = overview.find((s) => s.code === null)
  const alertCount = overview.filter((s) => s.code !== null && shelfLevel(s) !== '').length
  const current = overview.find((s) => s.code === sel)

  const filters = useMemo<StockFilters>(
    () => ({ q: '', status: 'all', shelf: sel ?? '', supplier: '', dictionary: '', sort: 'name', dir: 'asc' }),
    [sel],
  )
  const { data: pages, isLoading: loadingProducts } = useProducts(filters, sel !== null)
  const products = pages?.pages.flatMap((p) => p.rows) ?? []

  const printLabel = () => {
    if (!sel) return
    print(
      <div className="label" style={{ width: 340, textAlign: 'center', padding: '14px 12px' }}>
        <div style={{ font: '600 15px var(--font)', letterSpacing: '.08em', textTransform: 'uppercase' }}>Estantería</div>
        <div style={{ font: '700 72px/1 var(--font)', letterSpacing: '-.03em', margin: '4px 0 8px' }}>{sel}</div>
        {current?.name && <b style={{ fontSize: 18, lineHeight: 1.2 }}>{current.name}</b>}
      </div>,
    )
  }

  return (
    <div className="page in">
      <p className="lead">Cada estantería con su letra y número. Tocá una para ver qué hay, contar o mover repuestos.</p>

      {error && <div className="callout bad" style={{ marginBottom: 16 }}><Icon name="alert" /><div>No pudimos leer el depósito. Revisá la conexión.</div></div>}

      <div className="grid g3" style={{ marginBottom: 16 }}>
        <div className="tile"><small>Productos distintos</small><b className="num">{isLoading ? '…' : n(summary?.total ?? 0)}</b><em>en {groups.reduce((a, g) => a + g.shelves.length, 0)} estanterías</em></div>
        <div className="tile"><small>Unidades en el depósito</small><b className="num">{isLoading ? '…' : n(summary?.units ?? 0)}</b>
          <em>{summary && summary.value_cost > 0 ? `valen ${formatMoney(toCents(summary.value_cost))} a costo` : 'falta cargar los costos'}</em></div>
        <button className={`tile link ${alertCount ? 'alert' : ''}`} onClick={() => navigate('/stock?estado=alert')}>
          <small>Estanterías con alerta</small><b className="num">{isLoading ? '…' : alertCount}</b><em>con algo bajo el mínimo o sin stock</em>
        </button>
      </div>

      {unplaced && unplaced.products > 0 && (
        <div className="callout" style={{ marginBottom: 16 }}>
          <Icon name="tag" />
          <div>
            <b>{n(unplaced.products)} productos todavía no tienen estantería.</b>{' '}
            <button className="btn sm" onClick={() => navigate('/stock?shelf=-')}>Verlos y asignarles lugar</button>
          </div>
        </div>
      )}

      <div className="card">
        {isLoading ? <div className="empty">Cargando…</div> : groups.length === 0 ? (
          <div className="empty"><b>No hay estanterías cargadas</b>Se crean desde la base de datos (tabla shelves).</div>
        ) : (
          <div className="shelves">
            {groups.map((g) => (
              <div className="aisle" key={g.aisle}>
                <h3><span className="let">{g.aisle}</span>Pasillo {g.aisle}</h3>
                <small>{g.shelves.length} estantes</small>
                {g.shelves.map((s) => (
                  <button key={s.code} className={`slot ${shelfLevel(s)}`} aria-pressed={sel === s.code} onClick={() => setSel(s.code)}>
                    <b>{s.code}<em>{n(s.units)} u.</em></b>
                    <span>{s.name}</span>
                    <span>{s.products} productos</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
        <div className="legend">
          <span><i style={{ background: 'var(--good)' }} />Todo en orden</span>
          <span><i style={{ background: 'var(--warn)' }} />Algún producto bajo el mínimo</span>
          <span><i style={{ background: 'var(--bad)' }} />Algún producto sin stock</span>
        </div>
      </div>

      <div className="card mt">
        <h2>
          {sel ? `Estantería ${sel} · ${current?.name ?? ''}` : 'Elegí una estantería'}
          {sel && (
            <span className="row">
              <button className="btn sm" onClick={() => setCounting(true)} disabled={products.length === 0}><Icon name="clip" />Contar estantería</button>
              <button className="btn sm" onClick={printLabel}><Icon name="tag" />Etiqueta del estante</button>
            </span>
          )}
        </h2>
        {!sel ? <div className="empty">Elegí una estantería del mapa para ver su contenido.</div>
          : loadingProducts ? <div className="empty">Cargando…</div>
          : products.length === 0 ? <div className="empty"><b>Estantería vacía</b>Asignale este lugar a un producto desde Stock.</div>
          : (
            <div className="list">
              {products.map((p) => (
                <div className="li" key={p.id}>
                  <div className="t"><b>{p.name}</b><span>{p.code ?? 'sin código'}{p.brand ? ` · ${p.brand}` : ''}</span></div>
                  <StatusBadge status={p.status} />
                  <b className="num" style={{ minWidth: 34, textAlign: 'right' }}>{p.counted ? p.stock : '—'}</b>
                  <button className="btn sm" onClick={() => setMoving(p)}><Icon name="swap" />Mover</button>
                  <button className="btn sm ghost" onClick={() => setOpenId(p.id)}>Abrir</button>
                </div>
              ))}
            </div>
          )}
      </div>

      <ProductModal key={openId ?? 'none'} id={openId} onClose={() => setOpenId(null)} />
      {counting && sel && <CountShelfModal shelf={sel} products={products} onClose={() => setCounting(false)} />}
      {moving && <MoveModal product={moving} onClose={() => setMoving(null)} />}
    </div>
  )
}

function CountShelfModal({ shelf, products, onClose }: { shelf: string; products: ProductRow[]; onClose: () => void }) {
  const toast = useToast()
  const refresh = useRefreshStock()
  const [counted, setCounted] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [key] = useState(newKey)
  const diffs = countDiffs(products, counted)

  const save = async () => {
    setBusy(true)
    try {
      const r = await adjustStock(key, diffs, `Conteo de la estantería ${shelf}`)
      refresh()
      toast(r.changed ? `Se ajustaron ${r.changed} productos de ${shelf}` : 'No había diferencias')
      onClose()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open onClose={onClose} size="lg" title={`Contar estantería ${shelf}`}
      sub="Escribí lo que contás en cada lugar. Lo que dejes vacío no se toca."
      footer={<>
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn primary" onClick={() => void save()} disabled={busy || diffs.length === 0}>
          {diffs.length ? `Ajustar ${diffs.length} ${diffs.length === 1 ? 'producto' : 'productos'}` : 'Sin diferencias'}
        </button>
      </>}
    >
      <div className="list">
        {products.map((p, i) => {
          const raw = counted[p.id] ?? ''
          const diff = raw.trim() !== '' && Number.isInteger(Number(raw)) ? Number(raw) - p.stock : null
          return (
            <div className="li" key={p.id}>
              <div className="t"><b>{p.name}</b><span>{p.code ?? 'sin código'} · hay {p.counted ? p.stock : 'sin contar'}</span></div>
              {diff !== null && diff !== 0 && <span className={`badge ${diff > 0 ? 'b-ok' : 'b-low'}`}>{diff > 0 ? '+' : ''}{diff}</span>}
              <input
                className="input" style={{ width: 90 }} inputMode="numeric" aria-label={`Cantidad contada de ${p.name}`}
                placeholder={String(p.counted ? p.stock : 0)} value={raw} data-autofocus={i === 0 ? '' : undefined}
                onChange={(e) => setCounted((c) => ({ ...c, [p.id]: e.target.value.replace(/[^\d-]/g, '') }))}
              />
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

function MoveModal({ product, onClose }: { product: ProductRow; onClose: () => void }) {
  const toast = useToast()
  const refresh = useRefreshStock()
  const { data: shelves = [] } = useShelves()
  const [to, setTo] = useState(product.shelf ?? '')
  const [busy, setBusy] = useState(false)

  const move = async () => {
    setBusy(true)
    try {
      await moveProductsToShelf([product.id], to || null)
      refresh()
      toast(`${product.name} ahora está en ${to || 'ningún lugar'}`)
      onClose()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open onClose={onClose} size="sm" title="Mover de estantería" sub={product.name}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={() => void move()} disabled={busy || to === (product.shelf ?? '')}>Mover</button></>}
    >
      <label className="f" htmlFor="mv">Nueva ubicación</label>
      <select id="mv" className="input" value={to} onChange={(e) => setTo(e.target.value)}>
        <option value="">Sin ubicación</option>
        {shelves.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
      </select>
    </Modal>
  )
}
