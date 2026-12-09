import { useEffect, useMemo, useRef, useState } from 'react'
import { friendlyError } from '@/lib/errors'
import { formatMoney, toCents } from '@/lib/money'
import { useToast } from '@/ui/Toast'
import { adoptCatalogItem } from './api'
import { useCatalog, useRefreshStock } from './hooks'

interface Props {
  q: string
  /** id del proveedor; vacío = todos */
  supplierId: string
  onOpenProduct: (id: string) => void
}

/** Todos los artículos de las listas de proveedores. Los que ya están en el sistema se abren; el resto se puede cargar. */
export function CatalogBrowser({ q, supplierId, onOpenProduct }: Props) {
  const toast = useToast()
  const refresh = useRefreshStock()
  const sup = supplierId && supplierId !== '-' ? supplierId : null
  const { data, isLoading, error, fetchNextPage, hasNextPage, isFetchingNextPage } = useCatalog(q, sup, true)
  const rows = useMemo(() => data?.pages.flatMap((p) => p.rows) ?? [], [data])
  const total = data?.pages[0]?.total ?? 0
  const [busy, setBusy] = useState<string | null>(null)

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

  async function load(id: string, name: string) {
    setBusy(id)
    try {
      const r = await adoptCatalogItem(id)
      toast(`${name} · ${r.supplier}. Se suma al stock cuando lo cuentes o lo ingreses.`)
      refresh()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      {error && <div className="callout bad" style={{ margin: '10px 0' }}><div>{friendlyError(error)}</div></div>}
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr><th>Proveedor</th><th className="hs">Código</th><th>Producto</th><th className="hs">Código de barras</th><th className="r">Precio de lista (sin IVA)</th><th /></tr>
          </thead>
          <tbody>
            {rows.map((h) => (
              <tr key={h.id}>
                <td><span className="tag">{h.supplier}</span></td>
                <td className="hs mono">{h.code}</td>
                <td><span className="pname">{h.name}</span><span className="psub">{h.brand ?? 'Sin marca'}</span></td>
                <td className="hs mono">{h.ean ?? <span className="muted">—</span>}</td>
                <td className="r num">{h.cost === null ? <span className="muted">Sin precio</span> : formatMoney(toCents(h.cost))}</td>
                <td className="r">
                  {h.product_id
                    ? <button className="btn sm" onClick={() => onOpenProduct(h.product_id!)}>Ya en el sistema</button>
                    : <button className="btn sm" disabled={busy === h.id} onClick={() => void load(h.id, h.name)}>{busy === h.id ? 'Cargando…' : 'Cargar al sistema'}</button>}
                </td>
              </tr>
            ))}
            {!rows.length && !isLoading && (
              <tr><td colSpan={6}>
                <div className="empty"><b>No hay artículos con esa búsqueda</b>Probá con otro nombre, código o proveedor. Si todavía no cargaste las listas, usá “Catálogo de proveedor”.</div>
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div ref={sentinel} />
      <div className="row muted" style={{ marginTop: 12, fontSize: 12.5 }}>
        <span aria-live="polite">{isLoading ? 'Buscando…' : `${rows.length.toLocaleString('es-AR')} de ${total.toLocaleString('es-AR')} artículos de las listas`}{isFetchingNextPage ? ' · cargando más…' : ''}</span>
        {hasNextPage && !isFetchingNextPage && <button className="btn sm" onClick={() => void fetchNextPage()}>Ver más</button>}
      </div>
    </>
  )
}
