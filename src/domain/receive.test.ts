import { describe, expect, it } from 'vitest'
import { costRise, marginWith, purchaseTotal } from './receive'

describe('ingreso con costo', () => {
  it('avisa recién cuando el costo sube más de 8 %', () => {
    expect(costRise(100000, 108000)).toBeNull()
    expect(costRise(100000, 109000)).toBe(9)
    expect(costRise(100000, 90000)).toBeNull()
    expect(costRise(0, 50000)).toBeNull()
    expect(costRise(100000, null)).toBeNull()
  })
  it('margen con el costo nuevo', () => {
    expect(marginWith(200000, 120000)).toBe(40)
    expect(marginWith(0, 100)).toBeNull()
    expect(marginWith(100000, 120000)).toBe(-20)
  })
  it('total de la compra ignora renglones sin costo', () => {
    expect(purchaseTotal([{ qty: 4, cost: 120046 }, { qty: 2, cost: null }])).toBe(480184)
  })
})
