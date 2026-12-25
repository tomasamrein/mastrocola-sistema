import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import type { WidgetId } from '@/domain/dashboard'
import { formatMoney, toCents } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { useElementSize } from '@/lib/useElementWidth'
import { formatShortDateTime } from '@/lib/dates'
import { useReorderPlan, useSummary } from '../stock/hooks'
import type { ClientRow } from '../clients/api'
import { ClientPickModal } from '../sales/ClientPickModal'
import { PaymentModal } from '../sales/PaymentModal'
import { useQuotesSummary } from '../quotes/hooks'
import { useDashboardMoney, useSalesSeries } from './hooks'
import { useQuery } from '@tanstack/react-query'
import { cashTotals } from '@/domain/cash'
import { getCashDay } from '../cash/api'
import { listClients } from '../clients/api'

const n = (v: number) => v.toLocaleString('es-AR')
const money = (pesos: number) => formatMoney(toCents(pesos), { decimals: 0 })
const dash = '…'

function Tile({ label, value, note, onClick, alert }: { label: string; value: string; note: ReactNode; onClick?: () => void; alert?: boolean }) {
  const body = <><small>{label}</small><b className="num">{value}</b><em>{note}</em></>
  return onClick
    ? <button className={`tile link ${alert ? 'alert' : ''}`} onClick={onClick}>{body}</button>
    : <div className="tile">{body}</div>
}

function Empty({ title, text }: { title: string; text?: string }) {
  return <div className="empty"><b>{title}</b>{text}</div>
}

function Card({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="card wcard">
      <h2>{title}{aside}</h2>
      <div className="wbody">{children}</div>
    </div>
  )
}

// ------------------------------------------------------------------ accesos rápidos
function Acciones() {
  const navigate = useNavigate()
  const [picking, setPicking] = useState(false)
  const [paying, setPaying] = useState<ClientRow | null>(null)
  return (
    <>
      <div className="qa" style={{ margin: 0 }}>
        <button className="btn primary lg" onClick={() => navigate('/venta')}><Icon name="venta" />Nueva venta <kbd style={{ marginLeft: 4, background: '#ffffff26', borderColor: '#ffffff30', color: '#fff' }}>F2</kbd></button>
        <button className="btn lg" onClick={() => navigate('/stock/ingreso')}><Icon name="truck" />Ingreso de mercadería</button>
        <button className="btn lg" onClick={() => setPicking(true)}><Icon name="cash" />Registrar un pago</button>
        <button className="btn lg" onClick={() => navigate('/caja')}><Icon name="clip" />Cierre de caja</button>
        <button className="btn lg" onClick={() => navigate('/stock/conteo')}><Icon name="scan" />Contar stock</button>
        <button className="btn lg" onClick={() => navigate('/stock?accion=nuevo')}><Icon name="plus" />Nuevo producto</button>
      </div>
      {picking && <ClientPickModal onPick={(c) => { setPicking(false); if (c) setPaying(c) }} onClose={() => setPicking(false)} />}
      {paying && <PaymentModal clientId={paying.id} clientName={paying.name} balance={paying.balance} onClose={() => setPaying(null)} />}
    </>
  )
}

// ------------------------------------------------------------------ números
function VendidoHoy() {
  const { data: m, isLoading } = useDashboardMoney()
  const t = m?.today
  return <Tile label="Vendido hoy" value={isLoading ? dash : money(t?.ventas ?? 0)}
    note={t && t.n > 0 ? `${t.n} ${t.n === 1 ? 'venta' : 'ventas'} · ticket ${money(t.ventas / t.n)}` : 'Todavía no hay ventas hoy'} />
}
function GananciaHoy() {
  const { data: m, isLoading } = useDashboardMoney()
  const t = m?.today
  const gain = (t?.ventas ?? 0) - (t?.costo ?? 0)
  return <Tile label="Ganancia de hoy" value={isLoading ? dash : money(gain)}
    note={t && t.ventas > 0 ? `${Math.round((gain / t.ventas) * 100)}% de margen` : 'Venta menos costo'} />
}
function PorCobrar() {
  const navigate = useNavigate()
  const { data: m, isLoading } = useDashboardMoney()
  const r = m?.receivable
  return <Tile label="Por cobrar a clientes" value={isLoading ? dash : money(r?.total ?? 0)} onClick={() => navigate('/clientes')}
    note={<>{r?.accounts ?? 0} {r?.accounts === 1 ? 'cuenta con saldo' : 'cuentas con saldo'}{(r?.overdue_accounts ?? 0) > 0 && <> · <span className="delta down">{r!.overdue_accounts} {r!.overdue_accounts === 1 ? 'vencida' : 'vencidas'}</span></>}</>} />
}
function ParaReponer() {
  const navigate = useNavigate()
  const { data: s, isLoading } = useSummary()
  const total = (s?.out_count ?? 0) + (s?.low_count ?? 0)
  return <Tile label="Para reponer" value={isLoading ? dash : n(total)} alert={total > 0} onClick={() => navigate('/stock?estado=alert')}
    note={`${s?.out_count ?? 0} sin stock · ${s?.low_count ?? 0} con stock bajo`} />
}
function Presupuestos() {
  const navigate = useNavigate()
  const { data: s, isLoading } = useQuotesSummary()
  const stale = s?.stale.length ?? 0
  return <Tile label="Presupuestos abiertos" value={isLoading ? dash : n(s?.open_count ?? 0)} onClick={() => navigate('/presupuestos')}
    note={<>{(s?.open_total ?? 0) > 0 ? `por ${money(s!.open_total)}` : 'Ninguno esperando respuesta'}{stale > 0 && <> · <span className="delta down">{stale} sin respuesta</span></>}</>} />
}
function Productos() {
  const { data: s, isLoading } = useSummary()
  return <Tile label="Productos cargados" value={isLoading ? dash : n(s?.total ?? 0)} note="en el catálogo" />
}
function SinContar() {
  const navigate = useNavigate()
  const { data: s, isLoading } = useSummary()
  return <Tile label="Sin contar" value={isLoading ? dash : n(s?.uncounted ?? 0)} onClick={() => navigate('/stock?estado=uncounted')} note="todavía sin cantidad real" />
}
function Unidades() {
  const { data: s, isLoading } = useSummary()
  return <Tile label="Unidades en el depósito" value={isLoading ? dash : n(s?.units ?? 0)}
    note={(s?.value_cost ?? 0) > 0 ? `valen ${formatMoney(toCents(s!.value_cost), { decimals: 0 })} a costo` : 'contadas hasta ahora'} />
}

// ------------------------------------------------------------------ gráfico
function VentasDia() {
  const [days, setDays] = useState<7 | 30>(7)
  const { data = [], isLoading } = useSalesSeries(days)
  // Se dibuja en píxeles reales del módulo (que se puede agrandar): el texto de los ejes no se deforma ni se achica.
  const [ref, size] = useElementSize<HTMLDivElement>(SIZE0)
  const W = size.width, H = Math.max(size.height, 120)
  const max = Math.max(...data.map((d) => d.ventas), 1)
  const pad = 8, base = H - 22, bw = (W - pad * 2) / Math.max(data.length, 1)
  const total = data.reduce((s, d) => s + d.ventas, 0)
  const step = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(W / 52))))
  const label = (iso: string) => { const [, m, d] = iso.split('-'); return `${d}/${m}` }
  return (
    <Card title="Ventas por día" aside={
      <span className="seg" role="group" aria-label="Período">
        {([7, 30] as const).map((d) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{d} días</button>)}
      </span>}>
      {isLoading ? <Empty title="Cargando…" /> : total === 0 ? <Empty title="Todavía no hay ventas en este período" text="Cuando vendas, vas a ver acá cómo viene cada día." /> : (
        <div ref={ref} style={{ height: '100%', minHeight: 120 }}>
          <svg className="chart" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Ventas de los últimos ${days} días, total ${money(total)}`}>
            {[0, 0.5, 1].map((f) => <line key={f} className="gl" x1={pad} x2={W - pad} y1={base - f * (base - 12)} y2={base - f * (base - 12)} />)}
            {data.map((d, i) => {
              const h = (d.ventas / max) * (base - 12)
              const x = pad + i * bw + bw * 0.18
              const last = i === data.length - 1
              return (
                <g key={d.day} className="bar-g">
                  <title>{`${label(d.day)} · ${money(d.ventas)} · ${d.n} ${d.n === 1 ? 'venta' : 'ventas'}`}</title>
                  <rect className="grow" x={x} y={base - h} width={Math.max(bw * 0.64, 2)} height={Math.max(h, d.ventas > 0 ? 2 : 0)} rx={Math.min(4, bw * 0.3)}
                    style={{ ['--i' as string]: i, fill: last ? 'url(#gHome)' : 'var(--accent-line)' }} />
                  {(data.length - 1 - i) % step === 0 && <text className="ax" x={x + bw * 0.32} y={H - 6} textAnchor="middle">{last ? 'hoy' : label(d.day)}</text>}
                </g>
              )
            })}
            <defs><linearGradient id="gHome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--accent-2)" /><stop offset="1" stopColor="var(--accent)" /></linearGradient></defs>
          </svg>
        </div>
      )}
    </Card>
  )
}

const SIZE0 = { width: 600, height: 220 }

// ------------------------------------------------------------------ listas
function Row({ ic, tone, title, sub, right, onClick }: { ic: 'stock' | 'clientes' | 'venta' | 'cash' | 'documentos' | 'swap'; tone?: 'bad' | 'warn'; title: string; sub: string; right?: ReactNode; onClick?: () => void }) {
  const style = tone === 'bad' ? { background: 'var(--bad-soft)', color: 'var(--bad)' } : tone === 'warn' ? { background: 'var(--warn-soft)', color: 'var(--warn)' } : undefined
  return (
    <div className={`li ${onClick ? 'click' : ''}`} {...(onClick ? { role: 'button', tabIndex: 0, onClick, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') onClick() } } : {})}>
      <span className="av" style={style}><Icon name={ic} /></span>
      <div className="t"><b>{title}</b><span>{sub}</span></div>
      {right}
    </div>
  )
}

function Pendientes() {
  const navigate = useNavigate()
  const { data: plan = [] } = useReorderPlan()
  const { data: m } = useDashboardMoney()
  const { data: qs } = useQuotesSummary()
  const items: ReactNode[] = []
  plan.slice(0, 3).forEach((p) => items.push(
    <Row key={`p${p.product_id}`} ic="stock" tone={p.stock <= 0 ? 'bad' : 'warn'} title={p.name}
      sub={p.stock > 0 ? `Quedan ${p.stock}, el mínimo es ${p.min_stock}` : 'Sin stock'} onClick={() => navigate(`/stock?ficha=${p.product_id}`)} />))
  ;(m?.debtors ?? []).filter((d) => (d.oldest_days ?? 0) > 30).slice(0, 2).forEach((d) => items.push(
    <Row key={`d${d.id}`} ic="clientes" tone="bad" title={d.name} sub={`Deuda de ${d.oldest_days} días · ${money(d.balance)}`} onClick={() => navigate(`/clientes?id=${d.id}`)} />))
  ;(qs?.stale ?? []).slice(0, 2).forEach((x) => items.push(
    <Row key={`q${x.id}`} ic="documentos" title={`Presupuesto de ${x.client_name}`} sub={`${x.number} · ${money(x.total)} · hace ${x.age_days} d.`} onClick={() => navigate('/presupuestos')} />))
  return (
    <Card title="Pendientes" aside={items.length ? <small>Tocá para resolver</small> : undefined}>
      {items.length ? <div className="list">{items}</div> : <Empty title="Todo en orden" text="No hay nada pendiente." />}
    </Card>
  )
}

function MasPedido() {
  const { data: m, isLoading } = useDashboardMoney()
  const top = m?.top_products ?? []
  const mx = Math.max(...top.map((t) => t.units), 1)
  return (
    <Card title="Lo más pedido" aside={<small>Últimos 7 días</small>}>
      {isLoading ? <Empty title="Cargando…" /> : top.length === 0 ? <Empty title="Todavía no hay ventas" text="Acá vas a ver qué repuestos salen más." /> :
        top.map((t, i) => (
          <div className="rank" key={t.id}>
            <span className="n">{i + 1}</span><span className="nm" title={t.name}>{t.name}</span>
            <div className="pbar"><i style={{ width: `${(t.units / mx) * 100}%` }} /></div>
            <span className="u num">{t.units} u.</span>
          </div>
        ))}
    </Card>
  )
}

function QuienDebe() {
  const navigate = useNavigate()
  const { data: m, isLoading } = useDashboardMoney()
  const rows = m?.debtors ?? []
  return (
    <Card title="Quién te debe" aside={<button className="btn sm" onClick={() => navigate('/clientes')}>Ver todos</button>}>
      {isLoading ? <Empty title="Cargando…" /> : rows.length === 0 ? <Empty title="Nadie te debe" text="Todas las cuentas están al día." /> : (
        <div className="list">
          {rows.map((c) => (
            <div key={c.id} className="li click" role="button" tabIndex={0} onClick={() => navigate(`/clientes?id=${c.id}`)} onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/clientes?id=${c.id}`) }}>
              <span className="av">{c.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}</span>
              <div className="t"><b>{c.name}</b><span>{(c.oldest_days ?? 0) > 0 ? `Deuda más vieja: ${c.oldest_days} días` : 'Al día'}</span></div>
              <b className="num">{money(c.balance)}</b>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

function CajaHoy() {
  const navigate = useNavigate()
  const { data: c, isLoading } = useQuery({ queryKey: ['cash-day', 'hoy'], queryFn: () => getCashDay(null) })
  const t = c ? cashTotals(c) : null
  return <Tile label="Caja del día" value={isLoading || !t ? dash : formatMoney(t.collected, { decimals: 0 })} onClick={() => navigate('/caja')}
    note={t ? `${formatMoney(t.cash, { decimals: 0 })} efectivo · ${formatMoney(t.transfer, { decimals: 0 })} transf.` : 'efectivo y transferencias'} />
}

function SinComprar() {
  const navigate = useNavigate()
  const { data, isLoading } = useQuery({ queryKey: ['clients-idle'], queryFn: () => listClients('', 'idle', 0, 6) })
  const rows = data?.rows ?? []
  return (
    <Card title="Clientes sin comprar" aside={<button className="btn sm" onClick={() => navigate('/clientes')}>Ver todos</button>}>
      {isLoading ? <Empty title="Cargando…" /> : rows.length === 0 ? <Empty title="Todos compraron este mes" text="Ningún cliente lleva más de 30 días sin comprar." /> : (
        <div className="list">
          {rows.map((c) => (
            <div key={c.id} className="li click" role="button" tabIndex={0} onClick={() => navigate(`/clientes?id=${c.id}`)} onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/clientes?id=${c.id}`) }}>
              <span className="av">{c.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}</span>
              <div className="t"><b>{c.name}</b><span>{c.last_purchase_days === null ? 'Todavía no compró' : `Última compra hace ${c.last_purchase_days} días`}</span></div>
              {c.balance > 0 && <b className="num">{money(c.balance)}</b>}
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

function Actividad() {
  const navigate = useNavigate()
  const { data: m, isLoading } = useDashboardMoney()
  const rows = m?.activity ?? []
  return (
    <Card title="Actividad reciente">
      {isLoading ? <Empty title="Cargando…" /> : rows.length === 0 ? <Empty title="Sin movimientos" text="Las ventas y los pagos aparecen acá." /> : (
        <div className="list">
          {rows.map((a) => (
            <Row key={`${a.kind}${a.id}`} ic={a.kind === 'sale' ? 'venta' : a.kind === 'return' ? 'swap' : 'cash'} title={a.title} sub={`${formatShortDateTime(a.at)} · ${a.sub}`}
              right={<b className={`num ${a.kind === 'payment' ? 'money-in' : ''}`}>{a.kind === 'return' ? '-' : ''}{money(a.amount)}</b>}
              onClick={a.kind === 'sale' ? () => navigate('/clientes') : undefined} />
          ))}
        </div>
      )}
    </Card>
  )
}

function ReponerLista() {
  const navigate = useNavigate()
  const { data: plan = [], isLoading } = useReorderPlan()
  return (
    <Card title="Para reponer" aside={<button className="btn sm" onClick={() => navigate('/stock/pedido')}><Icon name="truck" />Armar pedido</button>}>
      {isLoading ? <Empty title="Cargando…" /> : plan.length === 0 ? <Empty title="Nada para reponer" text="Todo está por encima del mínimo." /> : (
        <div className="list">
          {plan.map((r) => (
            <div className="li click" key={r.product_id} role="button" tabIndex={0} onClick={() => navigate(`/stock?ficha=${r.product_id}`)} onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/stock?ficha=${r.product_id}`) }}>
              <div className="t"><b>{r.name}</b><span>{r.supplier ?? 'Sin proveedor'} · hay {r.stock}, mínimo {r.min_stock}</span></div>
              <span className={`badge ${r.stock <= 0 ? 'b-out' : 'b-low'}`}>{r.stock <= 0 ? 'Sin stock' : 'Stock bajo'}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

function PrimerosPasos() {
  const { data: s } = useSummary()
  const pending = (s?.uncounted ?? 0) > 0 || (s?.total ?? 0) === 0
  return (
    <Card title="Primeros pasos" aside={<small>Para tener el stock real en el sistema</small>}>
      {!pending ? <Empty title="Listo" text="Todo el stock está contado. Podés sacar este módulo." /> : (
        <ol className="steps">
          <li><div><b>Cargá los productos.</b><br /><span className="muted">Importá la planilla de Excel con los nombres y precios. Cada producto recibe su código de barras.</span></div></li>
          <li><div><b>Imprimí las etiquetas</b> y pegalas en cada repuesto o estante.<br /><span className="muted">Desde Stock, elegí los productos y tocá “Etiquetas”.</span></div></li>
          <li><div><b>Contá el depósito.</b><br /><span className="muted">En “Contar stock” escaneás cada repuesto, anotás la cantidad y guardás.</span></div></li>
        </ol>
      )}
    </Card>
  )
}

export const WIDGET_VIEWS: Record<WidgetId, () => ReactNode> = {
  acciones: () => <Acciones />,
  vendido_hoy: () => <VendidoHoy />,
  ganancia_hoy: () => <GananciaHoy />,
  por_cobrar: () => <PorCobrar />,
  para_reponer: () => <ParaReponer />,
  presupuestos: () => <Presupuestos />,
  productos: () => <Productos />,
  sin_contar: () => <SinContar />,
  unidades: () => <Unidades />,
  ventas_dia: () => <VentasDia />,
  pendientes: () => <Pendientes />,
  mas_pedido: () => <MasPedido />,
  quien_debe: () => <QuienDebe />,
  actividad: () => <Actividad />,
  reponer_lista: () => <ReponerLista />,
  primeros_pasos: () => <PrimerosPasos />,
  caja_hoy: () => <CajaHoy />,
  sin_comprar: () => <SinComprar />,
}
