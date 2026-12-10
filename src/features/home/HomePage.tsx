import { useNavigate } from 'react-router'
import { formatMoney, toCents } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { formatLongDate, greeting } from '@/lib/dates'
import { useBusiness, useReorderPlan, useSummary } from '../stock/hooks'

const n = (v: number) => v.toLocaleString('es-AR')

export function HomePage() {
  const navigate = useNavigate()
  const { data: s, isLoading, error } = useSummary()
  const { data: biz } = useBusiness()
  const { data: plan = [] } = useReorderPlan()
  const firstName = biz?.owner_name?.split(' ')[0]
  const today = formatLongDate()
  const reponer = (s?.out_count ?? 0) + (s?.low_count ?? 0)

  return (
    <div className="page in">
      <p className="lead">{greeting()}{firstName ? `, ${firstName}` : ''}. {today.charAt(0).toUpperCase() + today.slice(1)}: esto es lo que hay en el depósito.</p>

      <div className="qa">
        <button className="btn primary lg" onClick={() => navigate('/stock?accion=importar')}><Icon name="upload" />Cargar productos desde Excel</button>
        <button className="btn lg" onClick={() => navigate('/stock/conteo')}><Icon name="scan" />Contar stock</button>
        <button className="btn lg" onClick={() => navigate('/stock/ingreso')}><Icon name="truck" />Ingreso de mercadería</button>
        <button className="btn lg" onClick={() => navigate('/stock?accion=nuevo')}><Icon name="plus" />Nuevo producto</button>
      </div>

      {error && <div className="callout bad" style={{ marginBottom: 16 }}><Icon name="alert" /><div>No pudimos leer los datos. Revisá la conexión.</div></div>}

      <div className="grid g4 two">
        <div className="tile"><small>Productos cargados</small><b className="num">{isLoading ? '…' : n(s?.total ?? 0)}</b><em>en el catálogo</em></div>
        <button className="tile link" onClick={() => navigate('/stock?estado=uncounted')}><small>Sin contar</small><b className="num">{isLoading ? '…' : n(s?.uncounted ?? 0)}</b><em>todavía sin cantidad real</em></button>
        <button className={`tile link ${reponer ? 'alert' : ''}`} onClick={() => navigate('/stock?estado=alert')}><small>Para reponer</small><b className="num">{isLoading ? '…' : n(reponer)}</b><em>{s?.out_count ?? 0} sin stock · {s?.low_count ?? 0} con stock bajo</em></button>
        <div className="tile"><small>Unidades en el depósito</small><b className="num">{isLoading ? '…' : n(s?.units ?? 0)}</b><em>{(s?.value_cost ?? 0) > 0 ? `valen ${formatMoney(toCents(s?.value_cost ?? 0))} a costo` : 'contadas hasta ahora'}</em></div>
      </div>

      {plan.length > 0 && (
        <div className="card mt">
          <h2>Para reponer <span className="row"><button className="btn sm" onClick={() => navigate('/stock/pedido')}><Icon name="truck" />Armar pedido</button></span></h2>
          <div className="list">
            {plan.slice(0, 5).map((r) => (
              <div className="li click" key={r.product_id} role="button" tabIndex={0}
                onClick={() => navigate(`/stock?ficha=${r.product_id}`)} onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/stock?ficha=${r.product_id}`) }}>
                <div className="t"><b>{r.name}</b><span>{r.supplier ?? 'Sin proveedor'} · hay {r.stock}, mínimo {r.min_stock}</span></div>
                <span className={`badge ${r.stock <= 0 ? 'b-out' : 'b-low'}`}>{r.stock <= 0 ? 'Sin stock' : 'Stock bajo'}</span>
              </div>
            ))}
          </div>
          {plan.length > 5 && <p className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>y {plan.length - 5} más en el pedido sugerido.</p>}
        </div>
      )}

      {(s?.uncounted ?? 0) > 0 && (
        <div className="card mt">
          <h2>Primeros pasos <small>Para tener el stock real en el sistema</small></h2>
          <ol className="steps">
            <li><div><b>Cargá los productos.</b><br /><span className="muted">Importá la planilla de Excel con los nombres y precios. Cada producto recibe su código de barras.</span></div></li>
            <li><div><b>Imprimí las etiquetas</b> y pegalas en cada repuesto o estante.<br /><span className="muted">Desde Stock, elegí los productos y tocá “Etiquetas”.</span></div></li>
            <li><div><b>Contá el depósito.</b><br /><span className="muted">En “Contar stock” escaneás cada repuesto, anotás la cantidad y guardás. Los productos contados pasan a tener alertas de stock bajo.</span></div></li>
          </ol>
        </div>
      )}
    </div>
  )
}
