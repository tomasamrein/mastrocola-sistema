/** Inicio personalizable: catálogo de módulos y lógica pura del diseño (sin React ni red). */

export const GRID_COLS = 12

export type WidgetId =
  | 'acciones' | 'vendido_hoy' | 'ganancia_hoy' | 'por_cobrar' | 'para_reponer' | 'productos' | 'sin_contar' | 'unidades'
  | 'presupuestos' | 'ventas_dia' | 'pendientes' | 'mas_pedido' | 'quien_debe' | 'actividad' | 'reponer_lista' | 'primeros_pasos'
  | 'caja_hoy' | 'sin_comprar'

export interface WidgetDef {
  id: WidgetId
  title: string
  desc: string
  /** Tamaño inicial en celdas (12 columnas). */
  w: number
  h: number
  minW: number
  minH: number
}

export const WIDGETS: readonly WidgetDef[] = [
  { id: 'acciones', title: 'Accesos rápidos', desc: 'Nueva venta, ingreso, registrar pago y más', w: 12, h: 2, minW: 4, minH: 2 },
  { id: 'vendido_hoy', title: 'Vendido hoy', desc: 'Total de ventas del día y cantidad de remitos', w: 3, h: 3, minW: 2, minH: 3 },
  { id: 'ganancia_hoy', title: 'Ganancia de hoy', desc: 'Venta menos costo, con el margen', w: 3, h: 3, minW: 2, minH: 3 },
  { id: 'por_cobrar', title: 'Por cobrar', desc: 'Lo que te deben los clientes', w: 3, h: 3, minW: 2, minH: 3 },
  { id: 'para_reponer', title: 'Para reponer', desc: 'Productos sin stock o con stock bajo', w: 3, h: 3, minW: 2, minH: 3 },
  { id: 'presupuestos', title: 'Presupuestos abiertos', desc: 'Cuántos hay esperando respuesta y por cuánto', w: 3, h: 3, minW: 2, minH: 3 },
  { id: 'productos', title: 'Productos cargados', desc: 'Cuántos hay en el catálogo', w: 3, h: 3, minW: 2, minH: 3 },
  { id: 'sin_contar', title: 'Sin contar', desc: 'Productos que todavía no tienen cantidad real', w: 3, h: 3, minW: 2, minH: 3 },
  { id: 'unidades', title: 'Unidades en el depósito', desc: 'Total de unidades y su valor a costo', w: 3, h: 3, minW: 2, minH: 3 },
  { id: 'ventas_dia', title: 'Ventas por día', desc: 'Gráfico de los últimos 7 o 30 días', w: 8, h: 6, minW: 4, minH: 4 },
  { id: 'pendientes', title: 'Pendientes', desc: 'Stock bajo, deudas vencidas y clientes pasados de límite', w: 4, h: 6, minW: 3, minH: 3 },
  { id: 'mas_pedido', title: 'Lo más pedido', desc: 'Repuestos más vendidos de los últimos 7 días', w: 4, h: 6, minW: 3, minH: 3 },
  { id: 'quien_debe', title: 'Quién te debe', desc: 'Clientes con más saldo y su deuda más vieja', w: 4, h: 6, minW: 3, minH: 3 },
  { id: 'actividad', title: 'Actividad reciente', desc: 'Últimas ventas y pagos', w: 4, h: 6, minW: 3, minH: 3 },
  { id: 'reponer_lista', title: 'Lista para reponer', desc: 'Los productos que faltan, con su proveedor', w: 6, h: 6, minW: 3, minH: 3 },
  { id: 'caja_hoy', title: 'Caja del día', desc: 'Efectivo y transferencias que entraron hoy', w: 3, h: 3, minW: 2, minH: 3 },
  { id: 'sin_comprar', title: 'Clientes sin comprar', desc: 'Talleres que no compran hace más de 30 días', w: 4, h: 6, minW: 3, minH: 3 },
  { id: 'primeros_pasos', title: 'Primeros pasos', desc: 'Guía para cargar y contar el depósito', w: 12, h: 5, minW: 4, minH: 3 },
]

const BY_ID = new Map<string, WidgetDef>(WIDGETS.map((w) => [w.id, w]))
export const widgetDef = (id: string): WidgetDef | undefined => BY_ID.get(id)

export interface LayoutItem { i: WidgetId; x: number; y: number; w: number; h: number }
export interface DashboardLayout { v: 1; items: LayoutItem[] }

/** Diseño de fábrica, en el orden del prototipo. */
export const DEFAULT_ORDER: readonly WidgetId[] = [
  'acciones', 'vendido_hoy', 'ganancia_hoy', 'por_cobrar', 'para_reponer',
  'ventas_dia', 'pendientes', 'mas_pedido', 'quien_debe', 'actividad', 'primeros_pasos',
]

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi)
const int = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback)

/** Acomoda los módulos de izquierda a derecha y en filas nuevas cuando no entran. */
export function flowLayout(ids: readonly WidgetId[]): DashboardLayout {
  const items: LayoutItem[] = []
  let x = 0, y = 0, rowH = 0
  for (const id of ids) {
    const d = widgetDef(id)
    if (!d) continue
    if (x + d.w > GRID_COLS) { x = 0; y += rowH; rowH = 0 }
    items.push({ i: id, x, y, w: d.w, h: d.h })
    x += d.w
    rowH = Math.max(rowH, d.h)
  }
  return { v: 1, items }
}

export const defaultLayout = (): DashboardLayout => flowLayout(DEFAULT_ORDER)

/**
 * Lee lo guardado con desconfianza: descarta módulos que ya no existen o repetidos y fuerza
 * posiciones y tamaños válidos. Los módulos nuevos del catálogo NO se agregan solos: quedan en "Agregar módulo".
 */
export function normalizeLayout(raw: unknown): DashboardLayout {
  const list = (raw as { items?: unknown } | null)?.items
  if (!Array.isArray(list)) return defaultLayout()
  const seen = new Set<string>()
  const items: LayoutItem[] = []
  for (const r of list) {
    const it = r as Partial<Record<keyof LayoutItem, unknown>> | null
    const id = typeof it?.i === 'string' ? it.i : ''
    const def = widgetDef(id)
    if (!def || seen.has(id)) continue
    seen.add(id)
    const w = clamp(int(it?.w, def.w), def.minW, GRID_COLS)
    const h = Math.max(int(it?.h, def.h), def.minH)
    const x = clamp(int(it?.x, 0), 0, GRID_COLS - w)
    const y = Math.max(int(it?.y, 0), 0)
    items.push({ i: def.id, x, y, w, h })
  }
  return { v: 1, items }
}

/** Orden de lectura (arriba→abajo, izquierda→derecha): lo que se usa en pantallas angostas. */
export const readingOrder = (items: readonly LayoutItem[]): LayoutItem[] =>
  [...items].sort((a, b) => a.y - b.y || a.x - b.x)

export const placedIds = (l: DashboardLayout): Set<string> => new Set(l.items.map((i) => i.i))
export const availableWidgets = (l: DashboardLayout): WidgetDef[] => {
  const p = placedIds(l)
  return WIDGETS.filter((w) => !p.has(w.id))
}

/** Suma un módulo al final (debajo de todo), con su tamaño inicial. */
export function addWidget(l: DashboardLayout, id: WidgetId): DashboardLayout {
  const def = widgetDef(id)
  if (!def || placedIds(l).has(id)) return l
  const bottom = l.items.reduce((m, it) => Math.max(m, it.y + it.h), 0)
  return { v: 1, items: [...l.items, { i: id, x: 0, y: bottom, w: def.w, h: def.h }] }
}

export const removeWidget = (l: DashboardLayout, id: string): DashboardLayout =>
  ({ v: 1, items: l.items.filter((it) => it.i !== id) })

/** Aplica las posiciones que devuelve la grilla (ignora lo que no es un módulo conocido). */
export function applyGridLayout(l: DashboardLayout, grid: readonly { i: string; x: number; y: number; w: number; h: number }[]): DashboardLayout {
  const pos = new Map(grid.map((g) => [g.i, g]))
  return normalizeLayout({ items: l.items.map((it) => ({ ...it, ...(pos.get(it.i) ?? {}) })) })
}

export const sameLayout = (a: DashboardLayout, b: DashboardLayout): boolean => {
  if (a.items.length !== b.items.length) return false
  const m = new Map(b.items.map((i) => [i.i, i]))
  return a.items.every((i) => {
    const o = m.get(i.i)
    return !!o && o.x === i.x && o.y === i.y && o.w === i.w && o.h === i.h
  })
}
