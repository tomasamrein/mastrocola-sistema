import { Suspense, useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { AlertsBell } from './AlertsBell'
import { CommandPalette } from './CommandPalette'
import { useBusiness, useSummary } from '@/features/stock/hooks'
import { supabase } from '@/lib/supabase'
import { Icon, type IconName } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { useTheme } from '@/ui/Theme'

interface NavItem { key: IconName; to: string; label: string }
const GROUPS: { title: string; items: NavItem[] }[] = [
  { title: 'Operación', items: [
    { key: 'inicio', to: '/', label: 'Inicio' },
    { key: 'venta', to: '/venta', label: 'Nueva venta' },
    { key: 'stock', to: '/stock', label: 'Stock' },
    { key: 'deposito', to: '/deposito', label: 'Depósito' },
  ] },
  { title: 'Gestión', items: [
    { key: 'clientes', to: '/clientes', label: 'Clientes' },
    { key: 'documentos', to: '/presupuestos', label: 'Presupuestos' },
    { key: 'documentos', to: '/documentos', label: 'Documentos' },
    { key: 'cash', to: '/caja', label: 'Cierre de caja' },
    { key: 'metricas', to: '/metricas', label: 'Métricas' },
  ] },
  { title: 'Sistema', items: [{ key: 'ajustes', to: '/ajustes', label: 'Ajustes' }] },
]
const ALL = GROUPS.flatMap((g) => g.items)

/** Mientras baja el código de una pantalla: esqueleto sobrio, sin saltos. */
function PageLoading() {
  return (
    <div className="page" aria-busy="true" aria-label="Cargando">
      <div className="skel" style={{ height: 18, width: '42%', marginBottom: 18 }} />
      <div className="grid g3">{[0, 1, 2].map((i) => <div key={i} className="skel" style={{ height: 104 }} />)}</div>
      <div className="skel mt" style={{ height: 280 }} />
    </div>
  )
}

function titleFor(path: string): string {
  if (path.startsWith('/stock/conteo')) return 'Contar stock'
  if (path.startsWith('/stock/ingreso')) return 'Ingreso de mercadería'
  if (path.startsWith('/stock/pedido')) return 'Pedido sugerido'
  const hit = ALL.find((i) => (i.to === '/' ? path === '/' : path.startsWith(i.to)))
  return hit?.label ?? 'MAS Repuestos'
}

export function AppLayout() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { theme, toggle } = useTheme()
  const summary = useSummary()
  const { data: biz } = useBusiness()
  const initials = (biz?.owner_name ?? 'M').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()
  const [more, setMore] = useState(false)
  const [palette, setPalette] = useState(false)
  const alerts = (summary.data?.out_count ?? 0) + (summary.data?.low_count ?? 0)
  const title = titleFor(pathname)

  useEffect(() => {
    document.title = `${title} · MAS Repuestos`
  }, [title])

  // Atajos: F2 nueva venta, "/" y Ctrl/⌘ K buscar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)
      if (e.key === 'F2') { e.preventDefault(); navigate('/venta') }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((o) => !o) }
      else if (e.key === '/' && !typing && !document.querySelector('[role=dialog]')) { e.preventDefault(); setPalette(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])

  return (
    <div className="app">
      <aside className="side">
        <div className="brand"><img className="mark" src="/logo.svg" alt="" /><div><b>MAS</b><span>Repuestos</span></div></div>
        <nav className="nav" aria-label="Secciones">
          {GROUPS.map((g) => (
            <div key={g.title}>
              <div className="nav-h">{g.title}</div>
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/'}>
                  <Icon name={i.key} />
                  {i.label}
                  {i.key === 'stock' && alerts > 0 && <span className="cnt hot">{alerts}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="spacer" />
        <div className="who">
          <div className="av">{initials}</div>
          <div><b>{biz?.owner_name ?? 'Mi negocio'}</b><span>{biz?.name ?? ''}</span></div>
          <button type="button" onClick={() => void supabase.auth.signOut()}>Salir</button>
        </div>
      </aside>

      <main className="main">
        <header className="bar">
          <h1>{title}</h1>
          <button className="searchbtn" type="button" onClick={() => setPalette(true)} aria-label="Buscar un repuesto">
            <Icon name="search" />
            <span>Buscar repuesto por nombre o código…</span>
            <kbd>Ctrl K</kbd>
          </button>
          <span className="sp" />
          <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
            <button type="button" className="ibtn mob" onClick={() => setPalette(true)} aria-label="Buscar"><Icon name="search" /></button>
            <AlertsBell />
            <button type="button" className="ibtn" onClick={toggle} aria-label="Cambiar tema" title="Tema claro / oscuro"><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>
            <button type="button" className="btn primary hide-m" onClick={() => navigate('/venta')}><Icon name="plus" />Nueva venta</button>
          </div>
        </header>
        <Suspense fallback={<PageLoading />}><Outlet /></Suspense>
      </main>

      <nav className="tabbar" aria-label="Secciones">
        <NavLink to="/" end><Icon name="inicio" />Inicio</NavLink>
        <NavLink to="/stock"><Icon name="stock" />Stock</NavLink>
        <NavLink to="/venta" className="fab" aria-label="Nueva venta"><i><Icon name="venta" /></i><span>Venta</span></NavLink>
        <NavLink to="/clientes"><Icon name="clientes" />Clientes</NavLink>
        <button type="button" onClick={() => setMore(true)}><Icon name="dots" />Más</button>
      </nav>

      <CommandPalette open={palette} onClose={() => setPalette(false)} />

      <Modal open={more} onClose={() => setMore(false)} title="Más opciones" size="sm">
        <div className="list">
          {['/deposito', '/presupuestos', '/documentos', '/caja', '/metricas', '/ajustes'].map((to) => {
            const item = ALL.find((i) => i.to === to)!
            return (
              <div key={to} className="li click" role="button" tabIndex={0}
                onClick={() => { setMore(false); navigate(item.to) }}
                onKeyDown={(e) => { if (e.key === 'Enter') { setMore(false); navigate(item.to) } }}>
                <span className="av"><Icon name={item.key} /></span><div className="t"><b>{item.label}</b></div>
              </div>
            )
          })}
          <div className="li click" role="button" tabIndex={0} onClick={toggle} onKeyDown={(e) => { if (e.key === 'Enter') toggle() }}>
            <span className="av"><Icon name="moon" /></span><div className="t"><b>Cambiar tema claro / oscuro</b></div>
          </div>
          <div className="li click" role="button" tabIndex={0} onClick={() => void supabase.auth.signOut()} onKeyDown={(e) => { if (e.key === 'Enter') void supabase.auth.signOut() }}>
            <span className="av"><Icon name="arrow" /></span><div className="t"><b>Salir</b></div>
          </div>
        </div>
      </Modal>
    </div>
  )
}
