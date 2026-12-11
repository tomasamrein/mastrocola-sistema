import { describe, expect, it } from 'vitest'
import { clampReturn, pickedUnits, refundTotal, returnableQty, type ReturnableItem } from './returns'

const item = (id: number, price: number, sold: number, returned = 0): ReturnableItem => ({ saleItemId: id, name: `i${id}`, price, sold, returned })

describe('devoluciones', () => {
  it('no deja devolver más de lo que queda', () => {
    const i = item(1, 100000, 3, 1)
    expect(returnableQty(i)).toBe(2)
    expect(clampReturn(i, 5)).toBe(2)
    expect(clampReturn(i, -1)).toBe(0)
    expect(clampReturn(i, 1.6)).toBe(2)
    expect(clampReturn(i, Number.NaN)).toBe(0)
  })
  it('devolver todo da exactamente el total de la venta (con descuento y redondeo)', () => {
    // 2 x 1000,50 + 1 x 2000 = 4001,00 con 10 % → 3601
    const items = [item(1, 100050, 2), item(2, 200000, 1)]
    expect(refundTotal(items, { 1: 2, 2: 1 }, 10, 0)).toBe(360100)
  })
  it('devolver en partes suma el total de la venta, sin perder ni sobrar pesos', () => {
    const sold = [item(1, 100050, 2), item(2, 200000, 1)]
    const first = refundTotal(sold, { 1: 1 }, 10, 0)
    const afterFirst = [item(1, 100050, 2, 1), item(2, 200000, 1)]
    const second = refundTotal(afterFirst, { 1: 1, 2: 1 }, 10, first)
    expect(first + second).toBe(360100)
    expect(first % 100).toBe(0)
  })
  it('sin nada elegido es 0', () => {
    expect(refundTotal([item(1, 5000, 1)], {}, 5, 0)).toBe(0)
    expect(pickedUnits([item(1, 5000, 3)], { 1: 2 })).toBe(2)
  })
})
