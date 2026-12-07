import { describe, expect, it } from 'vitest'
import { buildRows, canComposeName, chunk, detectColumns, hasError, summarize, toPayload, type Cell } from './import-products'

const sheet: Cell[][] = [
  ['Lista de precios Mastrocola', null, null],
  ['Producto', 'Precio', 'Marca'],
  ['Filtro de aceite Palio', 8900, 'Fram'],
  ['Bujía NGK BKR6E', '5.400,50', null],
  [null, null, null],
  ['Pastillas Clio', 'abc', ''],
  ['  filtro   de aceite palio ', 9000, 'FRAM'],
  ['Cable de freno', null, null],
]

describe('detectColumns', () => {
  it('encuentra los títulos aunque no estén en la primera fila', () => {
    const d = detectColumns(sheet)
    expect(d.headerRow).toBe(1)
    expect(d.guessed).toBe(false)
    expect(d.mapping.name).toBe(0)
    expect(d.mapping.price).toBe(1)
    expect(d.mapping.brand).toBe(2)
  })
  it('entiende sinónimos y tildes', () => {
    const d = detectColumns([['Código', 'Descripción', 'Precio de venta', 'Costo', 'Ubicación', 'Cód. de barras', 'Cantidad', 'Mínimo']])
    expect(d.mapping).toMatchObject({ internal_ref: 0, name: 1, price: 2, cost: 3, shelf: 4, ean: 5, stock: 6, min_stock: 7 })
  })
  it('sin títulos supone nombre y precio', () => {
    const d = detectColumns([['Filtro de aceite', 8900], ['Bujía', 5400]])
    expect(d.guessed).toBe(true)
    expect(d.headerRow).toBe(-1)
    expect(d.mapping.name).toBe(0)
    expect(d.mapping.price).toBe(1)
  })
})

describe('buildRows', () => {
  const d = detectColumns(sheet)
  const rows = buildRows(sheet, d.headerRow, d.mapping)

  it('saltea filas vacías y numera según la planilla', () => {
    expect(rows.map((r) => r.row)).toEqual([3, 4, 6, 7, 8])
  })
  it('lee importes argentinos y numéricos', () => {
    expect(rows[0]!.price).toBe(8900)
    expect(rows[1]!.price).toBe(5400.5)
  })
  it('marca error en precio inválido', () => {
    expect(hasError(rows[2]!)).toBe(true)
    expect(rows[2]!.issues[0]!.message).toContain('Precio inválido')
  })
  it('avisa repetidos y falta de precio', () => {
    expect(rows[3]!.issues.some((i) => i.message.includes('Repetido'))).toBe(true)
    expect(rows[4]!.issues.some((i) => i.message.includes('Sin precio'))).toBe(true)
    expect(hasError(rows[4]!)).toBe(false)
  })
  it('resume y arma el envío sin las filas con error', () => {
    expect(summarize(rows)).toEqual({ total: 5, ok: 4, errors: 1, warnings: 2 })
    expect(toPayload(rows)).toHaveLength(4)
  })
})

describe('validaciones de estantería y cantidades', () => {
  it('valida formato de estantería y enteros', () => {
    const data: Cell[][] = [['Producto', 'Precio', 'Estantería', 'Cantidad'], ['A', 1, 'a-1', 3], ['B', 1, 'zz', 2], ['C', 1, 'B-2', 1.5]]
    const d = detectColumns(data)
    const rows = buildRows(data, d.headerRow, d.mapping)
    expect(rows[0]!.shelf).toBe('A-1')
    expect(hasError(rows[0]!)).toBe(false)
    expect(hasError(rows[1]!)).toBe(true)
    expect(hasError(rows[2]!)).toBe(true)
  })
})

describe('chunk', () => {
  it('parte en tandas', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(chunk([], 3)).toEqual([])
  })
})

describe('planilla de cojinetes (código + medida, sin columna de nombre)', () => {
  const data: Cell[][] = [
    ['CODIGO', 'TIPO', 'VEHICULO', 'MEDIDA', 'MARCA', 'EQUIV'],
    ['10-873', 'biela', 'Renault 1.6 K4M', 'STD', 'Sintermetal', null],
    ['10-873', 'biela', 'Renault 1.6 K4M', '0,25mm/010', 'Sintermetal', null],
    ['R951', 'biela', 'Renault 1.6 K4M', '0,50mm/020', 'SGB', '10-873'],
    ['10-247', 'biela', 'Renault R19 diesel F8Q c/tr', 'STD', 'Sintermetal', null],
    ['10-247', 'biela', 'Renault R19 diesel F8Q  c/tr', 'STD', 'Sintermetal', null],
    ['F466740RA', 'biela', 'Renault R19', '1mm.', 'Glyco', '10-247'],
    ['X1', 'biela', 'Renault R19', 'enorme', 'Glyco', null],
  ]
  const d = detectColumns(data)

  it('detecta las columnas aunque no haya nombre', () => {
    expect(d.guessed).toBe(false)
    expect(d.headerRow).toBe(0)
    expect(d.mapping).toMatchObject({ name: null, internal_ref: 0, part_type: 1, vehicle: 2, measure: 3, brand: 4, equiv: 5 })
  })
  const rows = buildRows(data, d.headerRow, d.mapping, { namePrefix: 'Cojinete de' })

  it('arma el nombre y normaliza la medida', () => {
    expect(rows[0]!.name).toBe('10-873 · Cojinete de biela · Renault 1.6 K4M · STD')
    expect(rows[0]!.measure_mm).toBe(0)
    expect(rows[1]!.measure_mm).toBe(0.25)
    expect(rows[2]!.equiv_code).toBe('10-873')
    expect(rows[5]!.measure_mm).toBe(1)
  })
  it('mismo código con otra medida no es repetido; mismo código y medida sí', () => {
    expect(rows[1]!.issues).toEqual([])
    expect(rows[4]!.issues.some((i) => i.message.includes('Repetido'))).toBe(true)
    expect(hasError(rows[4]!)).toBe(false)
  })
  it('una medida inválida es error y queda fuera del envío', () => {
    expect(hasError(rows[6]!)).toBe(true)
    const payload = toPayload(rows)
    expect(payload).toHaveLength(6)
    expect(payload[2]).toMatchObject({ internal_ref: 'R951', part_type: 'biela', measure_mm: 0.5, equiv_code: '10-873' })
  })
  it('sin la columna de código no se arma el nombre', () => {
    const sin: Cell[][] = [['TIPO', 'VEHICULO', 'MEDIDA'], ['biela', 'Corsa', 'STD']]
    const dd = detectColumns(sin)
    expect(canComposeName(dd.mapping)).toBe(false)
    expect(dd.guessed).toBe(true)
  })
})

describe('listas de proveedores (CSV)', () => {
  const csv: Cell[][] = [
    ['Marca', 'Codigo', 'Supermedida', 'Descripcion', 'Precio', 'Codigo comercial', 'Marca comercial', 'SubRubro'],
    ['AA', 'EF1751', '020', 'ARBOL LEV.REN.CLIO', '104806.09', 'EF1751 020', 'AA', 'Arbol auxiliar'],
    ['7H', 'ET0132C1', '', 'DEP.REFRIG.REN.K4M', '34069.4', 'ET0132C1', 'Calorstat by Vernet', 'Deposito refrigerante'],
    ['7H', 'ET0132C2', '', 'DEP.REFRIG.REN.K4M', '33317.66', 'ET0132C2', 'Calorstat by Vernet', 'Deposito refrigerante'],
    ['7H', 'ET0132C2', '', 'DEP.REFRIG.REN.K4M', '33317.66', 'ET0132C2', 'Calorstat by Vernet', 'Deposito refrigerante'],
  ]
  const d = detectColumns(csv)
  it('prefiere "Código comercial" y "Marca comercial", y toma el SubRubro como tipo', () => {
    expect(d.mapping).toMatchObject({ internal_ref: 5, brand: 6, name: 3, price: 4, part_type: 7 })
    expect(d.mapping.measure).toBeNull()
  })
  it('mismo nombre y marca con otro código: dos productos; igual código: se unifica', () => {
    const rows = buildRows(csv, d.headerRow, d.mapping)
    expect(rows.map((r) => r.name)).toEqual([
      'ARBOL LEV.REN.CLIO', 'DEP.REFRIG.REN.K4M', 'DEP.REFRIG.REN.K4M · ET0132C2', 'DEP.REFRIG.REN.K4M · ET0132C2',
    ])
    expect(rows[1]!.issues).toEqual([])
    expect(rows[3]!.issues[0]!.message).toMatch(/Repetido/)
    expect(rows[0]).toMatchObject({ internal_ref: 'EF1751 020', brand: 'AA', price: 104806.09, part_type: 'arbol auxiliar' })
  })
  it('avisa si la entrada del diccionario no existe', () => {
    const sheet: Cell[][] = [['Producto', 'Precio', 'Diccionario'], ['Correa 1', 10, 'Correa elástica'], ['Correa 2', 10, 'Otra cosa']]
    const m = detectColumns(sheet)
    expect(m.mapping.dictionary).toBe(2)
    const rows = buildRows(sheet, m.headerRow, m.mapping, { dictionary: new Set(['correa elastica']) })
    expect(rows[0]!.issues).toEqual([])
    expect(rows[1]!.issues[0]!.message).toMatch(/no está en el diccionario/)
    expect(toPayload(rows)[0]!.dictionary).toBe('Correa elástica')
  })
})
