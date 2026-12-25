import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { matchCommands, type Command } from '@/domain/palette'
import { normalizeScan } from '@/domain/scan'
import { listClients } from '@/features/clients/api'
import { searchProducts, type StockFilters } from '@/features/stock/api'
import { StatusBadge } from '@/features/stock/status'
import { formatMoney, toCents } from '@/lib/money'
import { useDebounced } from '@/lib/useDebounced'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { useTheme } from '@/ui/Theme'

const COMMANDS: (Command & { to?: string })[] = [
  { id: 'inicio', label: 'Inicio', group: 'Ir a', to: '/' },
  { id: 'venta', label: 'Nueva venta', keywords: 'vender remito', group: 'Ir a', to: '/venta' },
  { id: 'stock', label: 'Stock', keywords: 'productos repuestos lista', group: 'Ir a', to: '/stock' },
  { id: 'deposito', label: 'Depósito', keywords: 'estanterias mapa pasillos', group: 'Ir a', to: '/deposito' },
  { id: 'clientes', label: 'Clientes', keywords: 'talleres cuenta corriente', group: 'Ir a', to: '/clientes' },
  { id: 'documentos', label: 'Documentos', keywords: 'remitos presupuestos recibos devoluciones resumenes', group: 'Ir a', to: '/documentos' },
  { id: 'caja', label: 'Cierre de caja', keywords: 'caja efectivo transferencias cobrado dia', group: 'Ir a', to: '/caja' },
  { id: 'metricas', label: 'Métricas', keywords: 'ganancia ventas', group: 'Ir a', to: '/metricas' },
  { id: 'ajustes', label: 'Ajustes', keywords: 'configuracion negocio', group: 'Ir a', to: '/ajustes' },
  { id: 'nuevo', label: 'Nuevo producto', keywords: 'crear alta', group: 'Acciones', to: '/stock?accion=nuevo' },
  { id: 'cliente-nuevo', label: 'Nuevo cliente', keywords: 'taller alta crear', group: 'Acciones', to: '/clientes' },
  { id: 'conteo', label: 'Contar stock', keywords: 'inventario escanear', group: 'Acciones', to: '/stock/conteo' },
  { id: 'ingreso', label: 'Ingreso de mercadería', keywords: 'ingreso masivo recibir', group: 'Acciones', to: '/stock/ingreso' },
  { id: 'codigos', label: 'Cargar códigos de barras', keywords: 'vincular ean', group: 'Acciones', to: '/stock/codigos' },
  { id: 'pedido', label: 'Pedido sugerido', keywords: 'reponer proveedor comprar', group: 'Acciones', to: '/stock/pedido' },
  { id: 'importar', label: 'Importar desde Excel', keywords: 'planilla xlsx', group: 'Acciones', to: '/stock?accion=importar' },
  { id: 'tema', label: 'Cambiar tema claro / oscuro', keywords: 'modo noche', group: 'Acciones' },
]

type Item = { key: string; group: string; label: string; sub?: string; status?: 'ok' | 'low' | 'out' | 'uncounted'; run: () => void }

/** Buscador global (Ctrl/⌘ K o "/"): repuestos, secciones y acciones, todo con teclado. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  const { toggle } = useTheme()
  const [q, setQ] = useState('')
  const [cursor, setCursor] = useState(0)
  const dq = useDebounced(q, 150)
  const term = normalizeScan(dq)

  const { data } = useQuery({
    queryKey: ['palette-products', term],
    enabled: open && term.length >= 2,
    queryFn: () => searchProducts({ q: term, status: 'all', shelf: '', supplier: '', dictionary: '', sort: 'name', dir: 'asc' } satisfies StockFilters, 0, 6),
    staleTime: 15_000,
  })

  const { data: clientsData } = useQuery({
    queryKey: ['palette-clients', term],
    enabled: open && term.length >= 2,
    queryFn: () => listClients(term, 'all', 0, 4),
    staleTime: 15_000,
  })

  const items = useMemo<Item[]>(() => {
    const go = (to: string) => () => { onClose(); navigate(to) }
    const prods: Item[] = (term.length >= 2 ? data?.rows ?? [] : []).map((p) => ({
      key: `p-${p.id}`, group: 'Repuestos', label: p.name,
      sub: `${p.code ?? 'sin código'}${p.brand ? ` · ${p.brand}` : ''}${p.shelf ? ` · ${p.shelf}` : ''} · ${p.counted ? `hay ${p.stock}` : 'sin contar'}`,
      status: p.status, run: go(`/stock?ficha=${p.id}`),
    }))
    const clients: Item[] = (term.length >= 2 ? clientsData?.rows ?? [] : []).map((c) => ({
      key: `cl-${c.id}`, group: 'Clientes', label: c.name,
      sub: `${c.city ?? 'Sin localidad'}${c.balance > 0 ? ` · debe ${formatMoney(toCents(c.balance))}` : ''}`,
      run: go(`/clientes?id=${c.id}`),
    }))
    const cmds: Item[] = matchCommands(q, COMMANDS).map((c) => ({
      key: `c-${c.id}`, group: c.group, label: c.label,
      run: c.id === 'tema' ? () => { toggle(); onClose() } : go((c as (typeof COMMANDS)[number]).to ?? '/'),
    }))
    return [...prods, ...clients, ...cmds]
  }, [data, clientsData, term, q, navigate, onClose, toggle])

  useEffect(() => { setCursor(0) }, [q, data])
  useEffect(() => { if (open) setQ('') }, [open])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, items.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); items[cursor]?.run() }
  }

  let lastGroup = ''
  return (
    <Modal open={open} onClose={onClose} title="Buscar" size="sm">
      <div className="sfield" style={{ marginBottom: 10 }}>
        <Icon name="search" />
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKeyDown} autoComplete="off"
          placeholder="Repuesto, sección o acción…" aria-label="Buscar repuestos, secciones y acciones" data-autofocus />
      </div>
      <div className="list" role="listbox" aria-label="Resultados">
        {items.length === 0 && <div className="empty"><b>Sin resultados</b>Probá con otro nombre o código.</div>}
        {items.map((it, i) => {
          const head = it.group !== lastGroup ? it.group : null
          lastGroup = it.group
          return (
            <div key={it.key}>
              {head && <div className="nav-h" style={{ color: 'var(--muted)', padding: '8px 4px 2px' }}>{head}</div>}
              <div className="li click" role="option" aria-selected={i === cursor} tabIndex={-1}
                style={i === cursor ? { background: 'var(--accent-soft)' } : undefined}
                onMouseEnter={() => setCursor(i)} onClick={it.run}>
                <div className="t"><b>{it.label}</b>{it.sub && <span>{it.sub}</span>}</div>
                {it.status && <StatusBadge status={it.status} />}
              </div>
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
