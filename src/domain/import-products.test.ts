import { describe, expect, it } from 'vitest'
import { buildRows, chunk, detectColumns, hasError, summarize, toPayload, type Cell } from './import-products'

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
