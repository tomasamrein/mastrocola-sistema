import { useState, type RefObject } from 'react'
import ReactGridLayout, { useContainerWidth, verticalCompactor } from 'react-grid-layout'
import 'react-grid-layout/css/styles.css'
import 'react-resizable/css/styles.css'
import {
  GRID_COLS, addWidget, applyGridLayout, availableWidgets, readingOrder, removeWidget, sameLayout, widgetDef, type DashboardLayout,
} from '@/domain/dashboard'
import { formatLongDate, greeting } from '@/lib/dates'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { useBusiness } from '../stock/hooks'
import { useDashboardLayout } from './hooks'
import { WIDGET_VIEWS } from './widgets'

const ROW_H = 40
const GAP = 16
/** Por debajo de este ancho no se arrastra: los módulos se apilan en una columna. */
const NARROW = 760

export function HomePage() {
  const { data: biz } = useBusiness()
  const { layout, loading, saveError, change, flush, reset } = useDashboardLayout()
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const { width, containerRef, mounted } = useContainerWidth()
  const firstName = biz?.owner_name?.split(' ')[0]
  const today = formatLongDate()
  const narrow = width > 0 && width < NARROW

  const onGrid = (grid: readonly { i: string; x: number; y: number; w: number; h: number }[]) => {
    if (!editing || !layout) return
    const next = applyGridLayout(layout, grid)
    if (!sameLayout(next, layout)) change(next)
  }
  const done = () => { setEditing(false); void flush() }
  const apply = (next: DashboardLayout) => change(next)

  return (
    <div className="page in">
      <div className="row" style={{ marginBottom: 16, alignItems: 'flex-start' }}>
        <p className="lead" style={{ margin: 0, flex: 1 }}>{greeting()}{firstName ? `, ${firstName}` : ''}. {today.charAt(0).toUpperCase() + today.slice(1)}: esto es lo que está pasando en el negocio.</p>
        {!narrow && (editing
          ? <div className="row">
              <button className="btn sm" onClick={() => setAdding(true)} disabled={!layout || availableWidgets(layout).length === 0}><Icon name="plus" />Agregar módulo</button>
              <button className="btn sm" onClick={() => { if (window.confirm('¿Volver al diseño original del inicio?')) void reset() }}>Restablecer</button>
              <button className="btn sm primary" onClick={done}><Icon name="check" />Listo</button>
            </div>
          : <button className="btn sm" onClick={() => setEditing(true)} disabled={!layout}><Icon name="edit" />Personalizar inicio</button>)}
      </div>

      {editing && <div className="callout info" style={{ marginBottom: 14 }}><Icon name="alert" /><div><b>Estás personalizando el inicio.</b> Arrastrá cada módulo para moverlo y tirá de la esquina para cambiarle el tamaño. Se guarda solo.</div></div>}
      {saveError && <div className="callout bad" style={{ marginBottom: 14 }}><Icon name="alert" /><div>No pudimos guardar el diseño. Se guardó en este navegador y lo volvemos a intentar al próximo cambio.</div></div>}

      <div ref={containerRef as RefObject<HTMLDivElement>} className={editing ? 'dash editing' : 'dash'}>
        {loading || !mounted ? <div className="empty">Cargando tu inicio…</div> : !layout ? null : layout.items.length === 0 ? (
          <div className="empty"><b>El inicio está vacío</b>Tocá “Personalizar inicio” y después “Agregar módulo”.</div>
        ) : narrow ? (
          <div className="dash-stack">
            {readingOrder(layout.items).map((it) => <div key={it.i} className="wg" style={{ minHeight: it.h * ROW_H + (it.h - 1) * GAP }}>{WIDGET_VIEWS[it.i]()}</div>)}
          </div>
        ) : (
          <ReactGridLayout
            width={width}
            layout={layout.items.map((it) => ({ ...it, minW: widgetDef(it.i)?.minW, minH: widgetDef(it.i)?.minH }))}
            gridConfig={{ cols: GRID_COLS, rowHeight: ROW_H, margin: [GAP, GAP], containerPadding: [0, 0] }}
            dragConfig={{ enabled: editing, cancel: '.wg-x' }}
            resizeConfig={{ enabled: editing }}
            compactor={verticalCompactor}
            onLayoutChange={onGrid}
          >
            {layout.items.map((it) => (
              <div key={it.i} className="wg">
                {editing && <button className="wg-x" aria-label={`Quitar ${widgetDef(it.i)?.title}`} title="Quitar de mi inicio" onClick={() => apply(removeWidget(layout, it.i))}>×</button>}
                <div className="wg-body">{WIDGET_VIEWS[it.i]()}</div>
              </div>
            ))}
          </ReactGridLayout>
        )}
      </div>

      {adding && layout && (
        <Modal open onClose={() => setAdding(false)} size="sm" title="Agregar módulo" sub="Elegí qué querés ver en tu inicio. Aparece abajo de todo y lo podés mover.">
          <div className="list">
            {availableWidgets(layout).map((w) => (
              <div key={w.id} className="li click" role="button" tabIndex={0}
                onClick={() => { apply(addWidget(layout, w.id)); setAdding(false) }}
                onKeyDown={(e) => { if (e.key === 'Enter') { apply(addWidget(layout, w.id)); setAdding(false) } }}>
                <div className="t"><b>{w.title}</b><span>{w.desc}</span></div>
                <Icon name="plus" />
              </div>
            ))}
            {availableWidgets(layout).length === 0 && <div className="empty">Ya tenés todos los módulos en tu inicio.</div>}
          </div>
        </Modal>
      )}
    </div>
  )
}
