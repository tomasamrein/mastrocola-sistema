import { useNavigate } from 'react-router'
import { formatMoney, toCents } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { useSummary } from '../stock/hooks'

const n = (v: number) => v.toLocaleString('es-AR')

export function HomePage() {
  const navigate = useNavigate()
  const { data: s, isLoading, error } = useSummary()
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'Buen día' : hour < 20 ? 'Buenas tardes' : 'Buenas noches'
  const today = new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Argentina/Buenos_Aires' })
  const reponer = (s?.out_count ?? 0) + (s?.low_count ?? 0)

  return (
    <div className="page in">
      <p className="lead">{greet}, Nico. {today.charAt(0).toUpperCase() + today.slice(1)}: esto es lo que hay en el depósito.</p>

      <div className="qa">
        <button className="btn primary lg" onClick={() => navigate('/stock?accion=importar')}><Icon name="upload" />Cargar productos desde Excel</button>
        <button className="btn lg" onClick={() => navigate('/stock/conteo')}><Icon name="scan" />Contar stock</button>
        <button className="btn lg" onClick={() => navigate('/stock?accion=nuevo')}><Icon name="plus" />Nuevo producto</button>
      </div>

      {error && <div className="callout bad" style={{ marginBottom: 16 }}><Icon name="alert" /><div>No pudimos leer los datos. Revisá la conexión.</div></div>}

      <div className="grid g4 two">
        <div className="tile"><small>Productos cargados</small><b className="num">{isLoading ? '…' : n(s?.total ?? 0)}</b><em>en el catálogo</em></div>
        <button className="tile link" onClick={() => navigate('/stock?estado=uncounted')}><small>Sin contar</small><b className="num">{isLoading ? '…' : n(s?.uncounted ?? 0)}</b><em>todavía sin cantidad real</em></button>
        <button className={`tile link ${reponer ? 'alert' : ''}`} onClick={() => navigate('/stock?estado=alert')}><small>Para reponer</small><b className="num">{isLoading ? '…' : n(reponer)}</b><em>{s?.out_count ?? 0} sin stock · {s?.low_count ?? 0} con stock bajo</em></button>
        <div className="tile"><small>Unidades en el depósito</small><b className="num">{isLoading ? '…' : n(s?.units ?? 0)}</b><em>{(s?.value_cost ?? 0) > 0 ? `valen ${formatMoney(toCents(s?.value_cost ?? 0))} a costo` : 'contadas hasta ahora'}</em></div>
      </div>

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
