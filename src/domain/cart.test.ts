import { describe, expect, it } from 'vitest'
import { addToCart, belowMinimum, cartProblems, cartTotals, type CartLine } from './cart'

const base = { productId: 'a', name: 'Bujía', code: 'BU-001', price: 100050, cost: 60000, shelf: 'A-1', stock: 5, minStock: 2 }

describe('carrito', () => {
  it('agrega y suma de a uno; avisa cuando se pasa del stock (para presupuestar)', () => {
    let lines: CartLine[] = []
    for (let i = 0; i < 5; i++) lines = addToCart(lines, base).lines
    expect(lines).toHaveLength(1)
    expect(lines[0]!.qty).toBe(5)
    const r = addToCart(lines, base)
    expect(r.over).toBe(true)
    expect(r.lines[0]!.qty).toBe(6)
    expect(addToCart([], { ...base, stock: 0 }).over).toBe(true)
  })

  it('calcula subtotal, descuento y total a peso entero (igual que la base)', () => {
    // 2 × $1.000,50 + 1 × $2.000 = $4.001 → 10 % = $3.600,90 → $3.601
    const lines: CartLine[] = [{ ...base, qty: 2 }, { ...base, productId: 'b', price: 200000, cost: 120000, qty: 1 }]
    expect(cartTotals(lines, 0)).toMatchObject({ subtotal: 400100, total: 400100, discount: 0, units: 3, profit: 400100 - 240000 })
    expect(cartTotals(lines, 10)).toMatchObject({ subtotal: 400100, total: 360100, discount: 40000 })
  })

  it('avisa qué queda bajo el mínimo y qué no se puede vender', () => {
    expect(belowMinimum([{ ...base, qty: 3 }])).toHaveLength(1)   // 5 - 3 = 2 <= 2
    expect(belowMinimum([{ ...base, qty: 2 }])).toHaveLength(0)
    expect(cartProblems([{ ...base, qty: 6 }])).toEqual(['De “Bujía” solo quedan 5'])
    expect(cartProblems([{ ...base, price: 0, qty: 1 }])[0]).toContain('no tiene precio')
    expect(cartProblems([{ ...base, qty: 6 }], true)).toEqual([])
    expect(cartProblems([{ ...base, stock: 0, qty: 1 }])).toEqual(['“Bujía” no tiene stock'])
    expect(cartProblems([{ ...base, price: 0, qty: 1 }], true)).toHaveLength(1)
  })
})
