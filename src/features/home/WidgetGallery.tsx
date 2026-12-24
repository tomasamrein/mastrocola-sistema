import type { ReactNode } from 'react'
import type { WidgetDef, WidgetId } from '@/domain/dashboard'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'

function MiniTile({ label, value, note, alert }: { label: string; value: string; note: string; alert?: boolean }) {
  return <div className={`tile ${alert ? 'alert' : ''}`}><small>{label}</small><b className="num">{value}</b><em>{note}</em></div>
}

function MiniRows({ rows }: { rows: [string, string, string?][] }) {
  return (
    <div className="list">
      {rows.map(([t, s, r], i) => (
        <div className="li" key={i}>
          <span className="av" aria-hidden />
          <div className="t"><b>{t}</b><span>{s}</span></div>
          {r && <b className="num">{r}</b>}
        </div>
      ))}
    </div>
  )
}

function MiniBars() {
  const h = [28, 46, 36, 62, 50, 78, 58]
  return (
    <svg viewBox="0 0 280 110" className="chart" role="presentation" preserveAspectRatio="none" style={{ height: 96 }}>
      {[0, 1, 2].map((i) => <line key={i} className="gl" x1="6" x2="274" y1={20 + i * 34} y2={20 + i * 34} />)}
      {h.map((v, i) => <rect key={i} x={14 + i * 38} y={100 - v} width="24" height={v} rx="4" style={{ fill: i === h.length - 1 ? 'var(--accent)' : 'var(--accent-line)' }} />)}
    </svg>
  )
}

function MiniRank() {
  return (
    <>
      {[['Pastillas de freno', 82, '24 u.'], ['Filtro de aceite', 60, '18 u.'], ['Correa elástica', 38, '11 u.']].map(([n, w, u], i) => (
        <div className="rank" key={i}><span className="n">{i + 1}</span><span className="nm">{n}</span><div className="pbar"><i style={{ width: `${w}%` }} /></div><span className="u num">{u}</span></div>
      ))}
    </>
  )
}

const PREVIEWS: Record<WidgetId, ReactNode> = {
  acciones: <div className="qa" style={{ margin: 0, flexWrap: 'wrap' }}><span className="btn primary">Nueva venta</span><span className="btn">Ingreso</span><span className="btn">Registrar pago</span><span className="btn">Contar stock</span></div>,
  vendido_hoy: <MiniTile label="Vendido hoy" value="$ 184.500" note="7 ventas · ticket $ 26.357" />,
  ganancia_hoy: <MiniTile label="Ganancia de hoy" value="$ 61.200" note="33% de margen" />,
  por_cobrar: <MiniTile label="Por cobrar a clientes" value="$ 1.250.000" note="12 cuentas con saldo" />,
  para_reponer: <MiniTile label="Para reponer" value="9" note="2 sin stock · 7 con stock bajo" alert />,
  presupuestos: <MiniTile label="Presupuestos abiertos" value="4" note="por $ 312.000" />,
  productos: <MiniTile label="Productos cargados" value="1.842" note="en el catálogo" />,
  sin_contar: <MiniTile label="Sin contar" value="320" note="todavía sin cantidad real" />,
  unidades: <MiniTile label="Unidades en el depósito" value="5.430" note="valen $ 8.900.000 a costo" />,
  ventas_dia: <><div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}><b style={{ fontSize: 13 }}>Ventas por día</b><span className="seg"><button type="button">7 días</button></span></div><MiniBars /></>,
  pendientes: <MiniRows rows={[['Pastillas de freno', 'Quedan 2, el mínimo es 6'], ['Taller Rodríguez', 'Deuda de 45 días · $ 50.000']]} />,
  mas_pedido: <MiniRank />,
  quien_debe: <MiniRows rows={[['Taller Rodríguez', 'Deuda más vieja: 45 días', '$ 50.000'], ['Gomería Sur', 'Al día', '$ 12.000']]} />,
  actividad: <MiniRows rows={[['Remito 0001-00000012', 'Hoy 10:32 · cuenta corriente', '$ 8.000'], ['Pago · recibo 0001-00000004', 'Ayer · efectivo', '$ 5.000']]} />,
  reponer_lista: <MiniRows rows={[['Filtro de aire', 'Proveedor Arcore · hay 1, mínimo 4'], ['Bujía NGK', 'Sin proveedor · hay 0, mínimo 6']]} />,
  caja_hoy: <MiniTile label="Caja del día" value="$ 96.400" note="$ 61.400 efectivo · $ 35.000 transf." />,
  sin_comprar: <MiniRows rows={[['Taller Rodríguez', 'Última compra hace 42 días'], ['Gomería Sur', 'Todavía no compró']]} />,
  primeros_pasos: <ol className="steps"><li><div><b>Cargá los productos.</b></div></li><li><div><b>Imprimí las etiquetas.</b></div></li><li><div><b>Contá el depósito.</b></div></li></ol>,
}

/** Catálogo de módulos que todavía no están en el inicio, cada uno con una vista previa. */
export function WidgetGallery({ available, onAdd, onClose }: { available: WidgetDef[]; onAdd: (id: WidgetId) => void; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} size="lg" title="Agregar módulo" sub="Elegí qué querés ver en tu inicio. Aparece abajo de todo y después lo movés donde quieras."
      footer={<button className="btn" onClick={onClose}>Cerrar</button>}>
      {available.length === 0 ? <div className="empty"><b>Ya tenés todos los módulos</b>No queda ninguno para agregar.</div> : (
        <div className="gal">
          {available.map((w) => (
            <button key={w.id} type="button" className="gcard" onClick={() => onAdd(w.id)} aria-label={`Agregar ${w.title}`}>
              <div className="gprev" aria-hidden>{PREVIEWS[w.id]}</div>
              <div className="gtxt"><b>{w.title}</b><span>{w.desc}</span></div>
              <span className="gadd"><Icon name="plus" />Agregar</span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  )
}
