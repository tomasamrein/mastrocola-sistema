import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { compareLabel, delta, niceMax, PERIODS, rankBy, shortMoney, type Period, type RankKey, type RankRow } from '@/domain/metrics'
import { formatMoney, toCents } from '@/lib/money'
import { supabase } from '@/lib/supabase'
import { useElementWidth } from '@/lib/useElementWidth'
import { Icon } from '@/ui/icons'

interface PeriodStats {
  ventas: number; costo: number; ganancia: number; margen: number; n: number; ticket: number
  contado: number; cuenta: number; cobros: number; reintegros: number; entra: number
  compras: number; ingreso_unidades: number; ingreso_sin_costo: number
}
interface Metrics {
  days: number; from: string; to: string
  current: PeriodStats; previous: PeriodStats
  series: { day: string; ventas: number; ganancia: number }[]
  products: RankRow[]
  categories: { name: string; rev: number }[]
  clients: { client_id: string; name: string; n: number; rev: number; profit: number }[]
  aging: { d0_15: number; d16_30: number; d31_60: number; d60_plus: number }
  idle: { value: number; count: number; top: { id: string; name: string; stock: number; shelf: string | null; value: number }[] }
}

async function getMetrics(days: Period): Promise<Metrics> {
  const { data, error } = await supabase.rpc('metrics', { p_days: days })
  if (error) throw new Error(error.message)
  return data as Metrics
}

const money = (pesos: number) => formatMoney(toCents(pesos))
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase()

function Delta({ cur, prev }: { cur: number; prev: number }) {
  const d = delta(cur, prev)
  if (!d) return null
  return <span className={`delta ${d.up ? 'up' : 'down'}`}>{d.up ? '▲' : '▼'} {d.pct}%</span>
}

export function MetricsPage() {
  const [days, setDays] = useState<Period>(7)
  const [rank, setRank] = useState<RankKey>('units')
  const navigate = useNavigate()
  const { data: m, isLoading, error } = useQuery({ queryKey: ['metrics', days], queryFn: () => getMetrics(days), placeholderData: keepPreviousData })

  return (
    <div className="page in">
      <p className="lead">Cuánto entra y cuánto ganás de verdad. Todo sale de lo que se vende, se devuelve y se cobra en el sistema.</p>
      <div className="row" style={{ marginBottom: 16 }}>
        <div className="seg" role="group" aria-label="Período">
          {PERIODS.map((p) => <button key={p.days} aria-pressed={days === p.days} onClick={() => setDays(p.days)}>{p.label}</button>)}
        </div>
        <span style={{ flex: 1 }} />
        <span className="muted" style={{ fontSize: 12.5 }}>Comparado con {compareLabel(days)}</span>
      </div>
      {error ? <div className="callout bad"><Icon name="alert" /><div>No pudimos calcular las métricas.</div></div> : isLoading || !m ? <div className="card"><div className="empty">Cargando…</div></div> : (
        <Body m={m} days={days} rank={rank} setRank={setRank} onClient={(id) => navigate(`/clientes?id=${id}`)} onProduct={(id) => navigate(`/stock?ficha=${id}`)} />
      )}
    </div>
  )
}

function Body({ m, days, rank, setRank, onClient, onProduct }: {
  m: Metrics; days: Period; rank: RankKey; setRank: (k: RankKey) => void; onClient: (id: string) => void; onProduct: (id: string) => void
}) {
  const S = m.current, P = m.previous
  const agingRows: [string, number][] = [['0 a 15 días', m.aging.d0_15], ['16 a 30 días', m.aging.d16_30], ['31 a 60 días', m.aging.d31_60], ['Más de 60 días', m.aging.d60_plus]]
  const street = agingRows.reduce((s, [, v]) => s + Number(v), 0)
  const ranked = rankBy(m.products, rank)
  const rankMax = ranked[0]?.[rank] || 1
  return (
    <>
      <div className="grid g3">
        <div className="tile"><Spark values={m.series.map((d) => d.ventas)} /><small>Vendido</small><b className="num">{money(S.ventas)}</b><em>{S.n} {S.n === 1 ? 'venta' : 'ventas'} <Delta cur={S.ventas} prev={P.ventas} /></em></div>
        <div className="tile"><Spark values={m.series.map((d) => d.ganancia)} color="var(--good)" /><small>Ganancia <span className="muted" style={{ fontWeight: 400 }}>(venta menos costo)</span></small><b className="num" style={{ color: 'var(--good)' }}>{money(S.ganancia)}</b><em>{Math.round(S.margen)}% de margen <Delta cur={S.ganancia} prev={P.ganancia} /></em></div>
        <div className="tile"><small>Ticket promedio</small><b className="num">{money(S.ticket)}</b><em>por venta <Delta cur={S.ticket} prev={P.ticket} /></em></div>
      </div>

      <div className="grid g21 mt">
        <div className="card"><h2>Ventas por día <small>Ganancia sobre costo</small></h2><Bars series={m.series} /></div>
        <div className="card">
          <h2>Entra y sale <small>Plata real del período</small></h2>
          <div className="sumrow"><span>Ventas de contado</span><b className="num">{money(S.contado)}</b></div>
          <div className="sumrow"><span>Cobros de cuenta corriente</span><b className="num">{money(S.cobros)}</b></div>
          {S.reintegros > 0 && <div className="sumrow"><span>Reintegros por devoluciones</span><b className="num">−{money(S.reintegros)}</b></div>}
          <div className="sumrow strong"><span>Entra</span><b className="num money-in">+{money(S.entra)}</b></div>
          <div className="sumrow" style={{ marginTop: 10 }}><span>Compra de mercadería</span><b className="num">{money(S.compras)}</b></div>
          <div className="sumrow strong"><span>Sale</span><b className="num" style={{ color: 'var(--bad)' }}>−{money(S.compras)}</b></div>
          <div className="total"><span>Diferencia</span><b className="num" style={{ color: S.entra - S.compras >= 0 ? 'var(--good)' : 'var(--bad)' }}>{money(S.entra - S.compras)}</b></div>
          <p className="hint">
            Vendiste {money(S.cuenta)} a cuenta corriente en el período.
            {S.ingreso_sin_costo > 0 && ` ${S.ingreso_sin_costo} ${S.ingreso_sin_costo === 1 ? 'unidad ingresó' : 'unidades ingresaron'} sin costo y no suman a las compras.`}
            {' '}No incluye gastos fijos (alquiler, sueldos).
          </p>
        </div>
      </div>

      <div className="grid g2 mt">
        <div className="card">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>Ranking de productos
            <span className="seg" role="group" aria-label="Ordenar ranking" style={{ marginLeft: 'auto' }}>
              {([['units', 'Unidades'], ['profit', 'Ganancia'], ['rev', 'Ventas']] as const).map(([k, l]) => <button key={k} aria-pressed={rank === k} onClick={() => setRank(k)}>{l}</button>)}
            </span>
          </h2>
          {ranked.length === 0 ? <div className="empty">Todavía no hay ventas en este período.</div> : ranked.map((x, i) => (
            <div key={x.product_id} className="rank" role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => onProduct(x.product_id)} onKeyDown={(e) => { if (e.key === 'Enter') onProduct(x.product_id) }}>
              <span className="n">{i + 1}</span>
              <span className="nm" title={x.name}>{x.name}</span>
              <div className="pbar"><i style={{ width: `${Math.max(0, (x[rank] / rankMax) * 100)}%` }} /></div>
              <span className="u num">{rank === 'units' ? `${x.units} u.` : shortMoney(x[rank])}</span>
            </div>
          ))}
        </div>
        <div className="card"><h2>Qué rubro mueve el negocio <small>Por ventas</small></h2>
          {m.categories.length === 0 ? <div className="empty">Sin ventas en el período.</div> : <Donut items={m.categories} />}
          {m.categories.length > 0 && m.categories.every((c) => c.name === 'Sin rubro') && (
            <p className="hint" style={{ marginTop: 12 }}>Todavía no hay rubros asignados. Crealos en Ajustes → Rubros y asignalos desde Stock para ver qué mueve el negocio.</p>
          )}
        </div>
      </div>

      <div className="grid g3 mt">
        <div className="card"><h2>Mejores clientes</h2>
          <div className="list">
            {m.clients.length === 0 ? <div className="empty">Sin ventas a clientes en el período.</div> : m.clients.map((c) => (
              <div key={c.client_id} className="li click" role="button" tabIndex={0} onClick={() => onClient(c.client_id)} onKeyDown={(e) => { if (e.key === 'Enter') onClient(c.client_id) }}>
                <span className="av">{initials(c.name)}</span>
                <div className="t"><b>{c.name}</b><span>{c.n} {c.n === 1 ? 'compra' : 'compras'} · ganaste {money(c.profit)}</span></div>
                <b className="num">{money(c.rev)}</b>
              </div>
            ))}
          </div>
        </div>
        <div className="card"><h2>Plata en la calle <small>{money(street)}</small></h2>
          {agingRows.map(([label, v], i) => (
            <div key={label}>
              <div className="sumrow"><span>{label}</span><b className="num" style={i >= 2 && Number(v) > 0 ? { color: 'var(--bad)' } : undefined}>{money(Number(v))}</b></div>
              <div className={`pbar ${i >= 2 ? 'bad' : i ? 'warn' : ''}`} style={{ marginBottom: 6 }}><i style={{ width: `${street ? (Number(v) / street) * 100 : 0}%` }} /></div>
            </div>
          ))}
        </div>
        <div className="card"><h2>Stock parado <small>Sin ventas en 30 días</small></h2>
          <div className="tile" style={{ boxShadow: 'none', padding: '12px 14px', marginBottom: 8 }}>
            <small>Plata dormida en el depósito (a costo)</small><b className="num" style={{ fontSize: 22 }}>{money(m.idle.value)}</b>
            <em>{m.idle.count} {m.idle.count === 1 ? 'producto' : 'productos'}</em>
          </div>
          <div className="list">
            {m.idle.top.length === 0 ? <div className="empty"><b>Todo rota</b>Todos los productos con stock tuvieron ventas.</div> : m.idle.top.map((p) => (
              <div key={p.id} className="li click" role="button" tabIndex={0} onClick={() => onProduct(p.id)} onKeyDown={(e) => { if (e.key === 'Enter') onProduct(p.id) }}>
                <div className="t"><b>{p.name}</b><span>{p.stock} u.{p.shelf ? ` en ${p.shelf}` : ''}</span></div>
                <b className="num">{money(p.value)}</b>
              </div>
            ))}
          </div>
        </div>
      </div>
      {days === 1 && <p className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>El gráfico muestra los últimos 7 días para tener contexto.</p>}
    </>
  )
}

const DOW = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']

function Bars({ series }: { series: Metrics['series'] }) {
  // Se dibuja al ancho real del contenedor: el texto de los ejes mide siempre lo mismo, también en el celular.
  const [ref, W] = useElementWidth<HTMLDivElement>(720)
  const narrow = W < 520
  const H = narrow ? 210 : 250, L = narrow ? 40 : 54, R = 6, T = 10, B = 26
  const n = series.length
  const top = niceMax(Math.max(...series.map((d) => d.ventas), 1))
  const iw = Math.max(W - L - R, 10), ih = H - T - B, bw = iw / Math.max(n, 1), y0 = T + ih
  const step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / (narrow ? 46 : 64)))))
  const ticks = narrow ? [0, 2, 4] : [0, 1, 2, 3, 4]
  const label = (iso: string, last: boolean) => {
    if (last) return 'hoy'
    const [y, mo, d] = iso.split('-').map(Number) as [number, number, number]
    const dm = `${String(d).padStart(2, '0')}/${String(mo).padStart(2, '0')}`
    return n <= 8 && !narrow ? `${DOW[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]} ${dm}` : dm
  }
  if (series.every((d) => d.ventas === 0)) return <div className="empty"><b>Sin ventas en estos días</b>Cuando vendas, vas a ver acá cómo viene cada día.</div>
  return (
    <div ref={ref}>
      <svg className="chart" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Ventas por día, separadas en costo y ganancia">
        <defs>
          <linearGradient id="gGain" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--accent)" /><stop offset="1" stopColor="var(--accent-2)" /></linearGradient>
          <linearGradient id="gToday" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--accent-2)" /><stop offset="1" stopColor="var(--accent)" /></linearGradient>
        </defs>
        {ticks.map((i) => {
          const y = y0 - (ih * i) / 4
          return <g key={i}><line className="gl" x1={L} x2={W - R} y1={y} y2={y} /><text className="ax" x={L - 8} y={y + 3} textAnchor="end">{i ? shortMoney((top * i) / 4) : '0'}</text></g>
        })}
        {series.map((d, i) => {
          const last = i === n - 1
          const x = L + i * bw + bw * 0.16, w = Math.max(bw * 0.68, 2)
          const ventas = Math.max(d.ventas, 0)
          const hv = (ih * ventas) / top
          const hc = (ih * Math.max(ventas - d.ganancia, 0)) / top
          return (
            <g key={d.day} className={`bar-g ${last ? 'today' : ''}`}>
              <title>{`${label(d.day, false)} · vendido ${money(d.ventas)} · ganancia ${money(d.ganancia)}`}</title>
              <rect className="hit" x={L + i * bw} y={T} width={bw} height={ih} />
              {ventas > 0 && <>
                <rect className="c-cost grow" style={{ ['--i' as string]: i }} x={x} y={y0 - hc} width={w} height={Math.max(hc, 0)} />
                <rect className="c-gain grow" style={{ ['--i' as string]: i }} x={x} y={y0 - hv} width={w} height={Math.max(hv - hc, 0)} rx={Math.min(3, w / 2)} />
              </>}
              {(n - 1 - i) % step === 0 && <text className="ax" x={x + w / 2} y={H - 8} textAnchor="middle">{label(d.day, last)}</text>}
            </g>
          )
        })}
      </svg>
      <div className="legend">
        <span><i style={{ background: 'var(--surface-3)' }} />Costo de la mercadería</span>
        <span><i style={{ background: 'linear-gradient(var(--accent),var(--accent-2))' }} />Ganancia</span>
        {!narrow && <span className="muted">Alto total de la barra = lo vendido</span>}
      </div>
    </div>
  )
}

/** Minigráfico de tendencia para las tarjetas (área suave + línea). */
function Spark({ values, color = 'var(--accent)' }: { values: number[]; color?: string }) {
  if (values.length < 2 || values.every((v) => v === 0)) return null
  const w = 84, h = 34, mx = Math.max(...values, 1), mn = Math.min(...values, 0)
  const pts = values.map((v, i) => [(i * (w - 4)) / (values.length - 1) + 2, h - 3 - ((v - mn) / (mx - mn || 1)) * (h - 8)] as const)
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('')
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <path d={`${d}L${w - 2} ${h}L2 ${h}Z`} fill={color} opacity={0.12} />
      <path d={d} fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const DCOL = ['var(--accent)', 'var(--accent-2)', '#14B8A6', '#F59E0B', '#EC4899', '#64748B']

function Donut({ items }: { items: { name: string; rev: number }[] }) {
  const tot = items.reduce((a, x) => a + Number(x.rev), 0) || 1
  const R = 46, C = 2 * Math.PI * R
  let off = 0
  return (
    <div className="donut">
      <svg viewBox="0 0 120 120" role="img" aria-label="Reparto de las ventas por rubro">
        <circle r={R} cx={60} cy={60} fill="none" stroke="var(--surface-2)" strokeWidth={15} />
        {items.map((x, i) => {
          const len = (Number(x.rev) / tot) * C
          const el = <circle key={x.name} r={R} cx={60} cy={60} fill="none" stroke={DCOL[i % DCOL.length]} strokeWidth={15} strokeDasharray={`${Math.max(len - 2, 0)} ${C}`} strokeDashoffset={-off} transform="rotate(-90 60 60)"><title>{x.name}</title></circle>
          off += len
          return el
        })}
      </svg>
      <ul>{items.map((x, i) => <li key={x.name}><i style={{ background: DCOL[i % DCOL.length] }} /><span>{x.name}</span><b>{Math.round((Number(x.rev) / tot) * 100)}%</b></li>)}</ul>
    </div>
  )
}
