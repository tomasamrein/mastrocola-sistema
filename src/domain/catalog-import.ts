import { buildRows, detectColumns, hasError, normHeader, type Cell } from './import-products'

/**
 * Listas completas de proveedores para el catálogo (no es stock: sirve para reconocer el código al escanear).
 * Cada proveedor trae sus propias columnas; acá se reconocen por los títulos y se llevan a un formato común.
 * El precio de lista se toma como costo sin IVA; el IVA se resuelve al vender.
 */
export interface CatalogRow {
  /** número de fila en la planilla (1 = primera fila) */
  row: number
  code: string
  brand: string | null
  name: string
  /** solo códigos de barras de 8 a 14 dígitos */
  ean: string | null
  /** precio de lista sin IVA; null = el proveedor no lo informa (0 también cuenta como sin precio) */
  cost: number | null
}

export type PresetId = 'andretich' | 'rsf' | 'bramco' | 'generic'
export interface CatalogRead {
  preset: PresetId
  /** nombre sugerido para el proveedor (null si no se reconoce la lista) */
  supplier: string | null
  items: CatalogRow[]
  /** filas que no se pueden cargar */
  skipped: { row: number; message: string }[]
}

const text = (c: Cell): string => (c === null || c === undefined || c instanceof Date ? '' : String(c).replace(/\s+/g, ' ').trim())

/** Las listas de proveedores traen el precio con punto decimal (9571.30); Excel puede entregarlo como número. */
function listPrice(c: Cell): number | null {
  const s = text(c)
  if (s === '') return null
  const n = typeof c === 'number' ? c : Number(s.replace(',', '.'))
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.round(n * 100) / 100
}

export const cleanEan = (c: Cell): string | null => {
  const s = text(c).replace(/\s+/g, '')
  return /^\d{8,14}$/.test(s) ? s : null
}

const PRESETS: { id: Exclude<PresetId, 'generic'>; supplier: string; needs: string[] }[] = [
  { id: 'rsf', supplier: 'RSF', needs: ['codigorsf', 'articulo', 'preciovta', 'codigobar'] },
  { id: 'andretich', supplier: 'Andretich', needs: ['codigo', 'ean', 'descripcion', 'precio sin iva'] },
  { id: 'bramco', supplier: 'Bramco', needs: ['codigo', 'titulo', 'precio lista', 'marca'] },
]

function findPreset(headerCells: Cell[]) {
  const heads = headerCells.map(normHeader)
  return PRESETS.find((p) => p.needs.every((n) => heads.includes(n)))
}

export function parseCatalog(rows: Cell[][]): CatalogRead {
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const preset = findPreset(rows[r] ?? [])
    if (preset) return readPreset(rows, r, preset.id, preset.supplier)
  }
  return readGeneric(rows)
}

function readPreset(rows: Cell[][], headerRow: number, id: Exclude<PresetId, 'generic'>, supplier: string): CatalogRead {
  const heads = (rows[headerRow] ?? []).map(normHeader)
  const col = (name: string) => heads.indexOf(name)
  const c = {
    andretich: { code: col('codigo'), brand: col('marca'), name: col('descripcion'), ean: col('ean'), cost: col('precio sin iva') },
    rsf: { code: col('articulo'), brand: col('marca'), name: col('descripcio'), type: col('tipotxt'), ean: col('codigobar'), cost: col('preciovta') },
    bramco: { code: col('codigo'), brand: col('marca'), name: col('descripcion'), type: col('titulo'), cost: col('precio lista') },
  }[id] as Record<string, number>
  const at = (r: Cell[], k: string): Cell => (c[k] === undefined || c[k]! < 0 ? null : r[c[k]!])

  const items: CatalogRow[] = []
  const skipped: CatalogRead['skipped'] = []
  for (let i = headerRow + 1; i < rows.length; i++) {
    const r = rows[i] ?? []
    if (r.every((x) => text(x) === '')) continue
    const code = text(at(r, 'code'))
    let name: string
    if (id === 'rsf') {
      const type = text(at(r, 'type')).replace(/\s+(LIVIANOS|PESADOS)$/i, '')
      name = [type, text(at(r, 'name')).replace(/_+$/, '').trim()].filter(Boolean).join(' · ')
    } else if (id === 'bramco') {
      name = [text(at(r, 'type')), text(at(r, 'name'))].filter(Boolean).join(' · ')
    } else name = text(at(r, 'name'))
    if (!code) { skipped.push({ row: i + 1, message: 'Falta el código' }); continue }
    if (!name) { skipped.push({ row: i + 1, message: 'Falta el nombre' }); continue }
    items.push({ row: i + 1, code, brand: text(at(r, 'brand')) || null, name, ean: cleanEan(at(r, 'ean')), cost: listPrice(at(r, 'cost')) })
  }
  return { preset: id, supplier, items, skipped }
}

/** Planilla sin formato conocido (ej.: Arcore): se usan las columnas que reconoce el importador de productos. */
function readGeneric(rows: Cell[][]): CatalogRead {
  const d = detectColumns(rows)
  const m = { ...d.mapping, cost: d.mapping.cost ?? d.mapping.price, price: null }
  const parsed = buildRows(rows, d.headerRow, m)
  const items: CatalogRow[] = []
  const skipped: CatalogRead['skipped'] = []
  for (const p of parsed) {
    if (hasError(p)) { skipped.push({ row: p.row, message: p.issues.find((x) => x.level === 'error')!.message }); continue }
    if (!p.internal_ref) { skipped.push({ row: p.row, message: 'Falta el código' }); continue }
    items.push({ row: p.row, code: p.internal_ref, brand: p.brand, name: p.name, ean: cleanEan(p.ean), cost: p.cost && p.cost > 0 ? p.cost : null })
  }
  return { preset: 'generic', supplier: null, items, skipped }
}

export function toCatalogPayload(items: readonly CatalogRow[]) {
  return items.map((i) => ({ row: i.row, code: i.code, brand: i.brand, name: i.name, ean: i.ean, cost: i.cost }))
}
