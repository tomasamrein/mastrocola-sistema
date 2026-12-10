import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { groupBySupplier, orderText, whatsappUrl, type SupplierOrder } from '@/domain/reorder'
import { friendlyError } from '@/lib/errors'
import { Icon } from '@/ui/icons'
import { useToast } from '@/ui/Toast'
import { saveSupplierPhone } from './api'
import { useReorderPlan, useRefreshStock } from './hooks'

/** Pedido sugerido: lo que está sin stock o en el mínimo, agrupado por proveedor, listo para copiar o mandar por WhatsApp. */
export function ReorderPage() {
  const navigate = useNavigate()
  const { data: plan = [], isLoading, error } = useReorderPlan()
  const groups = useMemo(() => groupBySupplier(plan), [plan])
  const [qty, setQty] = useState<Record<string, number>>({})

  return (
    <div className="page in">
      <p className="lead">Lo que está sin stock o en el mínimo, agrupado por proveedor. Ajustá las cantidades y copiá el pedido o mandalo por WhatsApp.</p>
      <div className="row" style={{ marginBottom: 14 }}><button className="btn" onClick={() => navigate('/stock')}>Volver a Stock</button></div>

      {error && <div className="callout bad" style={{ marginBottom: 16 }}><Icon name="alert" /><div>No pudimos armar el pedido. Revisá la conexión.</div></div>}
      {isLoading ? <div className="card"><div className="empty">Cargando…</div></div>
        : groups.length === 0 ? <div className="card"><div className="empty"><b>No hay nada para pedir</b>Todo lo contado está por encima del mínimo.</div></div>
        : groups.map((g) => <SupplierCard key={g.supplierId ?? '-'} g={g} qty={qty} setQty={setQty} />)}
    </div>
  )
}

function SupplierCard({ g, qty, setQty }: { g: SupplierOrder; qty: Record<string, number>; setQty: (f: (q: Record<string, number>) => Record<string, number>) => void }) {
  const toast = useToast()
  const refresh = useRefreshStock()
  const [phone, setPhone] = useState('')
  const text = orderText(g.supplier, g.rows, qty)
  const url = whatsappUrl(g.phone, text)
  const total = g.rows.reduce((n, r) => n + (qty[r.product_id] ?? r.suggested), 0)

  const copy = async () => {
    try { await navigator.clipboard.writeText(text); toast('Pedido copiado') } catch { toast('No pudimos copiar. Seleccioná el texto a mano.', 'warn') }
  }
  const savePhone = async () => {
    if (!g.supplierId) return
    try { await saveSupplierPhone(g.supplierId, phone); refresh(); toast('Teléfono guardado') } catch (e) { toast(friendlyError(e), 'bad') }
  }

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2>
        {g.supplier} <span className="muted" style={{ fontWeight: 400 }}>· {g.rows.length} productos, {total} unidades</span>
        <span className="row">
          <button className="btn sm" onClick={() => void copy()}><Icon name="clip" />Copiar pedido</button>
          {url
            ? <a className="btn sm primary" href={url} target="_blank" rel="noreferrer"><Icon name="send" />WhatsApp</a>
            : <button className="btn sm" disabled title={g.supplierId ? 'Cargá el teléfono del proveedor' : 'Asignale un proveedor a estos productos'}><Icon name="send" />WhatsApp</button>}
        </span>
      </h2>
      {g.supplierId && !url && (
        <div className="row" style={{ marginBottom: 12 }}>
          <input className="input" style={{ maxWidth: 240 }} inputMode="tel" placeholder="Teléfono para WhatsApp (ej. 342 555-1234)" aria-label={`Teléfono de ${g.supplier}`} value={phone} onChange={(e) => setPhone(e.target.value)} />
          <button className="btn sm" onClick={() => void savePhone()} disabled={!phone.trim()}>Guardar teléfono</button>
        </div>
      )}
      <div className="list">
        {g.rows.map((r) => (
          <div className="li" key={r.product_id}>
            <div className="t"><b>{r.name}</b><span>{r.code ?? 'sin código'}{r.brand ? ` · ${r.brand}` : ''} · hay {r.stock}, mínimo {r.min_stock}</span></div>
            <input className="input num" type="number" min={0} style={{ width: 90, textAlign: 'right' }} aria-label={`Cantidad a pedir de ${r.name}`}
              value={qty[r.product_id] ?? r.suggested}
              onChange={(e) => { const n = Math.max(0, Math.floor(Number(e.target.value) || 0)); setQty((q) => ({ ...q, [r.product_id]: n })) }} />
          </div>
        ))}
      </div>
    </div>
  )
}
