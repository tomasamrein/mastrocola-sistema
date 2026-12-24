import { describe, expect, it } from 'vitest'
import { compareLabel, delta, niceMax, rankBy, shortMoney, type RankRow } from './metrics'

describe('métricas', () => {
  it('tope redondo del eje', () => {
    expect(niceMax(0)).toBe(1)
    expect(niceMax(87)).toBe(100)
    expect(niceMax(12_300)).toBe(15_000)
    expect(niceMax(250_000)).toBe(300_000)
  })
  it('variación contra el período anterior', () => {
    expect(delta(120, 100)).toEqual({ up: true, pct: 20 })
    expect(delta(50, 100)).toEqual({ up: false, pct: 50 })
    expect(delta(100, 0)).toBeNull()
    expect(delta(100.2, 100)).toBeNull()
    expect(delta(-50, -100)).toEqual({ up: true, pct: 50 })
  })
  it('pesos abreviados', () => {
    expect(shortMoney(800)).toBe('800')
    expect(shortMoney(15_400)).toBe('15 mil')
    expect(shortMoney(1_250_000)).toBe('1,25 M')
  })
  it('ranking por la medida elegida', () => {
    const rows: RankRow[] = [
      { product_id: 'a', name: 'A', units: 10, rev: 1000, profit: 100 },
      { product_id: 'b', name: 'B', units: 2, rev: 5000, profit: 2000 },
      { product_id: 'c', name: 'C', units: 10, rev: 3000, profit: 50 },
    ]
    expect(rankBy(rows, 'units').map((r) => r.product_id)).toEqual(['c', 'a', 'b'])
    expect(rankBy(rows, 'profit', 1)[0]!.product_id).toBe('b')
    expect(rankBy(rows, 'rev').map((r) => r.product_id)).toEqual(['b', 'c', 'a'])
  })
  it('texto de comparación', () => {
    expect(compareLabel(1)).toBe('ayer')
    expect(compareLabel(30)).toBe('los 30 días anteriores')
  })
})
