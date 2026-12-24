import { useState, type FormEvent } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { AUDIT_FILTERS, describeAudit, type AuditFilter } from '@/domain/audit'
import { formatCuit, isValidCuit } from '@/domain/clients'
import { arDate, formatShortDateTime } from '@/lib/dates'
import { friendlyError } from '@/lib/errors'
import { Icon } from '@/ui/icons'
import { useTheme } from '@/ui/Theme'
import { useToast } from '@/ui/Toast'
import { DEFAULT_DOC_FOOTER, updateBusiness, type Business, type BusinessInput } from '../stock/api'
import { useBusiness } from '../stock/hooks'
import { CategoriesCard } from '../stock/CategoryModals'
import { buildExport, listAudit, type ExportKind } from './api'

export function SettingsPage() {
  const { data: biz } = useBusiness()
  return (
    <div className="page in">
      <p className="lead">Los datos de tu negocio que salen en cada documento, las reglas de las alertas y el historial de cambios.</p>
      <div className="cols2">
        <div className="col">
          {biz ? <BusinessCard biz={biz} /> : <div className="card"><div className="skel" style={{ height: 320 }} /></div>}
          <CategoriesCard />
          <ExtrasCard />
        </div>
        <div className="col">
          {biz && <RulesCard biz={biz} />}
          <ExportCard />
          <AuditCard />
        </div>
      </div>
    </div>
  )
}

const toInput = (b: Business): BusinessInput => ({
  name: b.name, owner_name: b.owner_name, cuit: b.cuit, tax_condition: b.tax_condition, address: b.address, phone: b.phone, email: b.email,
  debt_days: b.settings?.debt_days ?? 30, reorder_factor: b.settings?.reorder_factor ?? 2, doc_footer: b.settings?.doc_footer ?? '',
})

function useSaveBusiness() {
  const qc = useQueryClient()
  const toast = useToast()
  return async (data: BusinessInput, ok: string) => {
    await updateBusiness(data)
    await qc.invalidateQueries({ queryKey: ['business'] })
    void qc.invalidateQueries({ queryKey: ['audit'] })
    toast(ok)
  }
}

// ------------------------------------------------------------------ datos del negocio
function BusinessCard({ biz }: { biz: Business }) {
  const save = useSaveBusiness()
  const [f, setF] = useState(() => ({ ...toInput(biz), cuit: biz.cuit ? formatCuit(biz.cuit) : '' }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof BusinessInput) => (e: { target: { value: string } }) => setF((o) => ({ ...o, [k]: e.target.value }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) return setError('Falta el nombre del negocio')
    if (f.cuit?.trim() && !isValidCuit(f.cuit)) return setError('El CUIT no es válido. Revisá los números.')
    setError('')
    setBusy(true)
    try {
      // las reglas se guardan con lo último que hay en la base, no con lo que tenía este formulario al abrir
      await save({ ...toInput(biz), ...pickBusiness(f), cuit: f.cuit?.replace(/\D/g, '') || null }, 'Datos guardados. Ya salen en los documentos nuevos.')
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  const field = (k: keyof BusinessInput, label: string, extra: Record<string, string> = {}) => (
    <div><label className="f" htmlFor={`b-${k}`}>{label}</label><input id={`b-${k}`} className="input" value={String(f[k] ?? '')} onChange={set(k)} {...extra} /></div>
  )
  return (
    <form className="card" onSubmit={submit}>
      <h2>Datos del negocio <small>Salen en cada documento</small></h2>
      <div className="fgrid">
        {field('name', 'Nombre comercial')}
        {field('owner_name', 'Responsable')}
        {field('cuit', 'CUIT', { inputMode: 'numeric', placeholder: '20-12345678-6' })}
        {field('tax_condition', 'Condición frente al IVA', { placeholder: 'Responsable inscripto' })}
        {field('address', 'Dirección')}
        {field('phone', 'Teléfono', { inputMode: 'tel' })}
      </div>
      {field('email', 'Email', { type: 'email' })}
      {error && <div className="callout bad" style={{ marginTop: 12 }}><Icon name="alert" /><div>{error}</div></div>}
      <button className="btn primary" style={{ marginTop: 16 }} disabled={busy}>{busy ? 'Guardando…' : 'Guardar datos'}</button>
    </form>
  )
}

const pickBusiness = (f: BusinessInput) => ({
  name: f.name.trim(), owner_name: f.owner_name, cuit: f.cuit, tax_condition: f.tax_condition, address: f.address, phone: f.phone, email: f.email,
})

// ------------------------------------------------------------------ reglas y apariencia
function RulesCard({ biz }: { biz: Business }) {
  const save = useSaveBusiness()
  const { theme, toggle } = useTheme()
  const [debt, setDebt] = useState(String(biz.settings?.debt_days ?? 30))
  const [factor, setFactor] = useState(String(biz.settings?.reorder_factor ?? 2))
  const [footer, setFooter] = useState(biz.settings?.doc_footer ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    const d = Number(debt)
    const fc = Number(factor.replace(',', '.'))
    if (!Number.isInteger(d) || d < 1 || d > 365) return setError('Los días para marcar una deuda vencida van de 1 a 365')
    if (!Number.isFinite(fc) || fc < 1 || fc > 10) return setError('El factor del pedido sugerido va de 1 a 10')
    setError('')
    setBusy(true)
    try {
      await save({ ...toInput(biz), debt_days: d, reorder_factor: fc, doc_footer: footer.trim() }, 'Reglas guardadas')
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Reglas y alertas</h2>
      <label className="f" htmlFor="r-debt">Marcar una deuda como vencida a los</label>
      <div className="row"><input id="r-debt" className="input" style={{ width: 100 }} type="number" min={1} max={365} value={debt} onChange={(e) => setDebt(e.target.value)} /><span className="muted">días</span></div>
      <label className="f" htmlFor="r-factor">Pedido sugerido: pedir hasta</label>
      <div className="row"><input id="r-factor" className="input" style={{ width: 100 }} inputMode="decimal" value={factor} onChange={(e) => setFactor(e.target.value)} /><span className="muted">veces el stock mínimo</span></div>
      <label className="f" htmlFor="r-footer">Leyenda al pie de los documentos</label>
      <input id="r-footer" className="input" maxLength={200} value={footer} onChange={(e) => setFooter(e.target.value)} placeholder={DEFAULT_DOC_FOOTER} />
      {error && <div className="callout bad" style={{ marginTop: 12 }}><Icon name="alert" /><div>{error}</div></div>}
      <button className="btn primary" style={{ marginTop: 16 }} disabled={busy}>{busy ? 'Guardando…' : 'Guardar reglas'}</button>
      <label className="f" style={{ marginTop: 18 }}>Apariencia</label>
      <div className="seg" role="group" aria-label="Apariencia">
        <button type="button" aria-pressed={theme === 'light'} onClick={() => theme !== 'light' && toggle()}>Claro</button>
        <button type="button" aria-pressed={theme === 'dark'} onClick={() => theme !== 'dark' && toggle()}>Oscuro</button>
      </div>
    </form>
  )
}

// ------------------------------------------------------------------ exportar y copias
const EXPORTS: { kind: ExportKind; title: string; text: string }[] = [
  { kind: 'productos', title: 'Productos', text: 'Lo que está en el depósito, con stock, costo y precio' },
  { kind: 'clientes', title: 'Clientes', text: 'Datos, límite de crédito y saldo de cada cuenta' },
  { kind: 'movimientos', title: 'Movimientos de stock', text: 'Ventas, ingresos, ajustes y devoluciones' },
]

function ExportCard() {
  const toast = useToast()
  const [busy, setBusy] = useState<ExportKind | null>(null)
  async function download(kind: ExportKind) {
    setBusy(kind)
    try {
      const csv = await buildExport(kind)
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `${kind}-${arDate()}.csv`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch (err) {
      toast(friendlyError(err), 'bad')
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="card">
      <h2>Copias y exportación</h2>
      <div className="callout warn"><Icon name="shield" /><div>Las copias automáticas diarias se activan al pasar el sistema al servidor definitivo. Mientras tanto, podés bajar tus datos cuando quieras.</div></div>
      <div className="list" style={{ marginTop: 10 }}>
        {EXPORTS.map((x) => (
          <div key={x.kind} className="li">
            <div className="t"><b>{x.title}</b><span>{x.text}</span></div>
            <button className="btn sm" disabled={busy !== null} onClick={() => void download(x.kind)}><Icon name="upload" />{busy === x.kind ? 'Armando…' : 'Descargar'}</button>
          </div>
        ))}
      </div>
      <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>Se descarga en formato CSV: se abre con Excel.</p>
    </div>
  )
}

// ------------------------------------------------------------------ historial de cambios
function AuditCard() {
  const [filter, setFilter] = useState<AuditFilter>('all')
  const [limit, setLimit] = useState(30)
  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ['audit', filter, limit], queryFn: () => listAudit(filter, limit), placeholderData: keepPreviousData,
  })
  const rows = data?.rows ?? []
  return (
    <div className="card">
      <h2>Historial de cambios <small>Quién cambió qué y cuándo</small></h2>
      <div className="chips scroll" style={{ marginBottom: 8 }}>
        {AUDIT_FILTERS.map((f) => <button key={f.key} className="chip" aria-pressed={filter === f.key} onClick={() => { setFilter(f.key); setLimit(30) }}>{f.label}</button>)}
      </div>
      {error ? <div className="callout bad"><Icon name="alert" /><div>No pudimos leer el historial.</div></div> : isLoading ? <div className="empty">Cargando…</div> : rows.length === 0 ? (
        <div className="empty"><b>Sin cambios registrados</b>Acá aparecen los cambios de precio, ajustes de stock, límites de crédito, devoluciones y anulaciones.</div>
      ) : (
        <div className="list" style={{ maxHeight: 420, overflowY: 'auto' }}>
          {rows.map((r) => {
            const d = describeAudit(r)
            return (
              <div key={r.id} className="li">
                <div className="t"><b>{d.title}</b><span>{d.detail}</span></div>
                <span className="muted num" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{formatShortDateTime(r.at)}</span>
              </div>
            )
          })}
        </div>
      )}
      {data && data.total > rows.length && (
        <div style={{ textAlign: 'center', marginTop: 10 }}><button className="btn sm" disabled={isFetching} onClick={() => setLimit((l) => l + 30)}>Ver más</button></div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ etapas adicionales
function ExtrasCard() {
  return (
    <div className="card">
      <h2>Etapas adicionales <small>Se cotizan aparte</small></h2>
      <div className="list">
        <div className="li"><span className="av"><Icon name="globe" /></span><div className="t"><b>Web con catálogo</b><span>Tus talleres ven precios y stock y hacen el pedido online</span></div><span className="badge b-mute">Opcional</span></div>
        <div className="li"><span className="av"><Icon name="chat" /></span><div className="t"><b>Asistente de WhatsApp con IA</b><span>Arma pedidos y responde consultas de tus clientes</span></div><span className="badge b-mute">Opcional</span></div>
      </div>
    </div>
  )
}
