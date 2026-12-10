import { describe, expect, it } from 'vitest'
import type { ShelfOverview } from '@/features/stock/api'
import { countDiffs, groupByAisle, shelfLevel } from './shelves'

const sh = (code: string | null, aisle: string | null, out = 0, low = 0): ShelfOverview => ({ code, aisle, name: code ?? 'Sin ubicación', products: 1, units: 1, out_count: out, low_count: low, uncounted: 0 })

describe('shelfLevel', () => {
  it('prioriza sin stock sobre bajo el mínimo', () => {
    expect(shelfLevel({ out_count: 1, low_count: 3 })).toBe('out')
    expect(shelfLevel({ out_count: 0, low_count: 2 })).toBe('low')
    expect(shelfLevel({ out_count: 0, low_count: 0 })).toBe('')
  })
})

describe('groupByAisle', () => {
  it('agrupa por pasillo, ordena y descarta "sin ubicación"', () => {
    const g = groupByAisle([sh('B-1', 'B'), sh('A-2', 'A'), sh('A-1', 'A'), sh(null, null)])
    expect(g.map((x) => x.aisle)).toEqual(['A', 'B'])
    expect(g[0]!.shelves.map((s) => s.code)).toEqual(['A-2', 'A-1'])
  })
})

describe('countDiffs', () => {
  const rows = [{ id: 'a', stock: 5 }, { id: 'b', stock: 0 }, { id: 'c', stock: 2 }]
  it('solo devuelve lo que difiere', () => {
    expect(countDiffs(rows, { a: '5', b: '3', c: '1' })).toEqual([{ product_id: 'b', new_qty: 3 }, { product_id: 'c', new_qty: 1 }])
  })
  it('ignora vacíos, negativos y decimales', () => {
    expect(countDiffs(rows, { a: '', b: '-1', c: '1.5' })).toEqual([])
  })
})
