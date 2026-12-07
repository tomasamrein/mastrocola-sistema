import { fromCents, parseMoney } from '@/lib/money'
import { cleanText, cleanType, composeName, parseMeasure } from './product-attrs'

export type Cell = string | number | boolean | Date | null | undefined
export type ImportField =
  | 'name' | 'price' | 'cost' | 'brand' | 'shelf' | 'ean' | 'internal_ref' | 'stock' | 'min_stock'
  | 'part_type' | 'vehicle' | 'measure' | 'equiv' | 'dictionary'

export const FIELD_LABELS: Record<ImportField, string> = {
  name: 'Producto',
  price: 'Precio de venta',
  cost: 'Costo',
  brand: 'Marca',
  shelf: 'Estantería',
  ean: 'Código de barras del fabricante',
  internal_ref: 'Código interno',
  stock: 'Cantidad que hay',
  min_stock: 'Stock mínimo',
  part_type: 'Tipo (ej.: biela)',
  vehicle: 'Vehículo / aplicación',
  measure: 'Medida (STD, 0,25…)',
  equiv: 'Equivale a (código)',
  dictionary: 'Diccionario (ej.: Correa elástica)',
}
export const FIELD_ORDER: ImportField[] = [
  'name', 'price', 'cost', 'brand', 'shelf', 'ean', 'internal_ref', 'stock', 'min_stock', 'part_type', 'vehicle', 'measure', 'equiv', 'dictionary',
]

export type Mapping = Record<ImportField, number | null>

export interface Issue { level: 'error' | 'warn'; message: string }
export interface ParsedRow {
  /** número de fila en la planilla (1 = primera fila) */
  row: number
  name: string
  brand: string | null
  /** en pesos, o null si no vino */
  price: number | null
  cost: number | null
  shelf: string | null
  ean: string | null
  internal_ref: string | null
  stock: number | null
  min_stock: number | null
  part_type: string | null
  vehicle: string | null
  /** milímetros: 0 = STD, null = no aplica */
  measure_mm: number | null
  equiv_code: string | null
  /** nombre de la entrada del diccionario, tal como vino */
  dictionary: string | null
  issues: Issue[]
}

export function normHeader(s: Cell): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function fieldForHeader(h: string): ImportField | null {
  if (!h) return null
  if (/\b(barra|barras|ean|gtin)\b/.test(h)) return 'ean'
  if (/\b(equiv|equivale|equivalente|equivalentes|equivalencia|equivalencias)\b/.test(h)) return 'equiv'
  if (/\b(medida|sobremedida)\b/.test(h)) return 'measure'
  if (/\b(vehiculo|aplicacion)\b/.test(h)) return 'vehicle'
  if (/\bdiccionario\b/.test(h)) return 'dictionary'
  if (/\b(tipo|subrubro|rubro|categoria|familia)\b/.test(h)) return 'part_type'
  if (/\bminimo\b|\bmin\b/.test(h)) return 'min_stock'
  if (/\bcosto\b|\bcompra\b/.test(h)) return 'cost'
  if (/\bprecio\b|\bpvp\b|\blista\b|\bimporte\b|\bvalor\b/.test(h)) return 'price'
  if (/\bmarca\b/.test(h)) return 'brand'
  if (/\bestanteria\b|\bubicacion\b|\blugar\b/.test(h)) return 'shelf'
  if (/\bstock\b|\bcantidad\b|\bexistencia\b|\bunidades\b/.test(h)) return 'stock'
  if (/\bproducto\b|\bnombre\b|\bdescripcion\b|\barticulo\b|\bdetalle\b|\brepuesto\b/.test(h)) return 'name'
  if (/\bcodigo\b|\bcod\b|\bsku\b|\bref\b|\breferencia\b/.test(h)) return 'internal_ref'
  return null
}

const emptyMapping = (): Mapping => ({
  name: null, price: null, cost: null, brand: null, shelf: null, ean: null, internal_ref: null, stock: null, min_stock: null,
  part_type: null, vehicle: null, measure: null, equiv: null, dictionary: null,
})

/** Sin columna de nombre se puede armar uno con código + tipo/vehículo/medida. */
export const canComposeName = (m: Mapping) =>
  m.name === null && m.internal_ref !== null && (m.part_type !== null || m.vehicle !== null || m.measure !== null)

export interface Detection {
  /** índice de la fila de títulos, o -1 si no se encontró */
  headerRow: number
  mapping: Mapping
  /** true si no se reconocieron títulos y se supuso "1ª columna = producto, 2ª = precio" */
  guessed: boolean
}

export function detectColumns(rows: Cell[][]): Detection {
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const mapping = emptyMapping()
    const commercial = new Set<ImportField>()
    ;(rows[r] ?? []).forEach((cell, c) => {
      const h = normHeader(cell)
      const f = fieldForHeader(h)
      if (!f) return
      // "Marca comercial" / "Código comercial" valen más que "Marca" / "Código" (listas de proveedores).
      const isCommercial = /\bcomercial\b/.test(h)
      if (mapping[f] === null || (isCommercial && !commercial.has(f))) {
        mapping[f] = c
        if (isCommercial) commercial.add(f)
      }
    })
    const found = Object.values(mapping).filter((v) => v !== null).length
    if ((mapping.name !== null || canComposeName(mapping)) && found >= 2) return { headerRow: r, mapping, guessed: false }
  }
  const width = Math.max(0, ...rows.slice(0, 10).map((r) => r.length))
  const mapping = emptyMapping()
  if (width >= 1) mapping.name = 0
  if (width >= 2) mapping.price = 1
  return { headerRow: -1, mapping, guessed: true }
}

function text(cell: Cell): string {
  if (cell === null || cell === undefined) return ''
  if (cell instanceof Date) return ''
  return String(cell).trim()
}

function intCell(cell: Cell, label: string, issues: Issue[]): number | null {
  const s = text(cell)
  if (s === '') return null
  const n = Number(s.replace(',', '.'))
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
    issues.push({ level: 'error', message: `${label} inválido: "${s}"` })
    return null
  }
  return n
}

function moneyCell(cell: Cell, label: string, issues: Issue[]): number | null {
  if (cell === null || cell === undefined || text(cell) === '') return null
  const cents = parseMoney(typeof cell === 'number' ? cell : text(cell))
  if (cents === null || cents < 0) {
    issues.push({ level: 'error', message: `${label} inválido: "${text(cell)}"` })
    return null
  }
  return fromCents(cents)
}

export function rowKey(name: string, brand: string | null): string {
  return `${normHeader(name)}|${normHeader(brand ?? '')}`
}

export interface BuildOptions {
  /** Texto delante del tipo cuando el nombre se arma solo (ej.: "Cojinete de"). */
  namePrefix?: string
  /** Entradas que existen en el diccionario (ya normalizadas con `normHeader`); si falta, no se revisa. */
  dictionary?: ReadonlySet<string>
}

export function buildRows(rows: Cell[][], headerRow: number, mapping: Mapping, opts: BuildOptions = {}): ParsedRow[] {
  const out: ParsedRow[] = []
  const seen = new Map<string, { row: number; ref: string | null }>()
  for (let i = headerRow + 1; i < rows.length; i++) {
    const r = rows[i] ?? []
    if (r.every((c) => text(c) === '')) continue
    const at = (f: ImportField): Cell => (mapping[f] === null ? null : r[mapping[f]!])
    const issues: Issue[] = []
    const brand = text(at('brand')) || null
    const internal_ref = text(at('internal_ref')) || null
    const part_type = cleanType(text(at('part_type')))
    const vehicle = cleanText(text(at('vehicle')))
    const equiv_code = cleanText(text(at('equiv')))
    const dictionary = cleanText(text(at('dictionary')))
    if (dictionary && opts.dictionary && !opts.dictionary.has(normHeader(dictionary))) {
      issues.push({ level: 'warn', message: `"${dictionary}" no está en el diccionario: queda sin clasificar` })
    }
    const m = parseMeasure(typeof at('measure') === 'number' ? (at('measure') as number) : text(at('measure')))
    if (m.error) issues.push({ level: 'error', message: m.error })
    if (m.warn) issues.push({ level: 'warn', message: m.warn })
    const measure_mm = m.value

    const composed = canComposeName(mapping)
    let name = composed
      ? composeName({ ref: internal_ref, type: part_type, vehicle, measure: measure_mm, prefix: opts.namePrefix })
      : text(at('name')).replace(/\s+/g, ' ')
    if (!name) issues.push({ level: 'error', message: 'Falta el nombre del producto' })
    if (composed && !internal_ref) issues.push({ level: 'error', message: 'Falta el código' })

    const price = moneyCell(at('price'), 'Precio', issues)
    const cost = moneyCell(at('cost'), 'Costo', issues)
    if (mapping.price !== null && price === null && !issues.some((x) => x.message.startsWith('Precio'))) {
      issues.push({ level: 'warn', message: 'Sin precio: queda en $ 0' })
    }

    const shelfRaw = text(at('shelf')).toUpperCase()
    const shelf = shelfRaw || null
    if (shelf && !/^[A-Z]-\d{1,3}$/.test(shelf)) {
      issues.push({ level: 'error', message: `Estantería inválida: "${shelfRaw}" (ejemplo: A-1)` })
    }

    const stock = intCell(at('stock'), 'Cantidad', issues)
    const min_stock = intCell(at('min_stock'), 'Stock mínimo', issues)

    if (name) {
      // Con medida, un producto es código + medida (el mismo código en otra medida es otro producto).
      const byRef = !!internal_ref && measure_mm !== null
      let key = byRef ? `ref|${normHeader(internal_ref!)}|${measure_mm}` : rowKey(name, brand)
      let first = seen.get(key)
      // Mismo nombre y marca pero otro código (listas de proveedores): son productos distintos, el código los diferencia.
      if (first && !byRef && internal_ref && normHeader(first.ref ?? '') !== normHeader(internal_ref)) {
        name = `${name} · ${internal_ref}`
        key = rowKey(name, brand)
        first = seen.get(key)
      }
      if (first !== undefined) {
        issues.push({
          level: 'warn',
          message: `Repetido en la planilla (igual a la fila ${first.row}): se unifica. Si son 2 unidades, sumalas en la cantidad`,
        })
      } else seen.set(key, { row: i + 1, ref: internal_ref })
    }

    out.push({
      row: i + 1,
      name,
      brand,
      price,
      cost,
      shelf,
      ean: text(at('ean')) || null,
      internal_ref,
      stock,
      min_stock,
      part_type,
      vehicle,
      measure_mm,
      equiv_code,
      dictionary,
      issues,
    })
  }
  return out
}

export const hasError = (r: ParsedRow) => r.issues.some((i) => i.level === 'error')

export function summarize(rows: ParsedRow[]) {
  const errors = rows.filter(hasError).length
  const warnings = rows.filter((r) => !hasError(r) && r.issues.length > 0).length
  return { total: rows.length, ok: rows.length - errors, errors, warnings }
}

/** Filas listas para mandar a la base (sin las que tienen error), en tandas. */
export function toPayload(rows: ParsedRow[]) {
  return rows.filter((r) => !hasError(r)).map((r) => ({
    row: r.row, name: r.name, brand: r.brand, price: r.price, cost: r.cost, shelf: r.shelf,
    ean: r.ean, internal_ref: r.internal_ref, stock: r.stock, min_stock: r.min_stock,
    part_type: r.part_type, vehicle: r.vehicle, measure_mm: r.measure_mm, equiv_code: r.equiv_code, dictionary: r.dictionary,
  }))
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}
