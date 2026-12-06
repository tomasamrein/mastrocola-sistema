import { describe, expect, it } from 'vitest'
import { applyDiscount, formatMoney, fromCents, lineTotal, marginPct, parseMoney, roundDiv, sumCents, toCents } from './money'

describe('toCents / fromCents', () => {
  it('convierte sin errores de float', () => {
    expect(toCents(0.1 + 0.2)).toBe(30)
    expect(toCents(1.005)).toBe(101)
    expect(toCents('1234.56')).toBe(123456)
    expect(fromCents(123456)).toBe(1234.56)
  })
  it('rechaza valores no finitos', () => {
    expect(() => toCents(NaN)).toThrow()
    expect(() => toCents('abc')).toThrow()
  })
})

describe('roundDiv', () => {
  it('redondea half-up', () => {
    expect(roundDiv(5, 2)).toBe(3)
    expect(roundDiv(4, 2)).toBe(2)
    expect(roundDiv(-5, 2)).toBe(-3)
    expect(roundDiv(149, 100)).toBe(1)
    expect(roundDiv(150, 100)).toBe(2)
  })
})

describe('formatMoney', () => {
  it('usa punto de miles y espacio no cortable', () => {
    expect(formatMoney(123456700)).toBe('$ 1.234.567')
    expect(formatMoney(0)).toBe('$ 0')
    expect(formatMoney(89000)).toBe('$ 890')
  })
  it('negativos', () => {
    expect(formatMoney(-150000)).toBe('-$ 1.500')
  })
  it('con centavos si se pide', () => {
    expect(formatMoney(123456, { decimals: 2 })).toBe('$ 1.234,56')
    expect(formatMoney(5, { decimals: 2 })).toBe('$ 0,05')
  })
  it('sin decimales redondea half-up', () => {
    expect(formatMoney(150)).toBe('$ 2')
    expect(formatMoney(149)).toBe('$ 1')
  })
})

describe('parseMoney', () => {
  it('entiende formatos argentinos y de Excel', () => {
    expect(parseMoney('1.234,56')).toBe(123456)
    expect(parseMoney('1234,5')).toBe(123450)
    expect(parseMoney('1234.56')).toBe(123456)
    expect(parseMoney('$ 12.500')).toBe(1250000)
    expect(parseMoney('12.500')).toBe(1250000)
    expect(parseMoney('8900')).toBe(890000)
    expect(parseMoney(8900.5)).toBe(890050)
    expect(parseMoney('-1.000,00')).toBe(-100000)
  })
  it('devuelve null si no es un importe', () => {
    expect(parseMoney('')).toBeNull()
    expect(parseMoney(null)).toBeNull()
    expect(parseMoney('abc')).toBeNull()
    expect(parseMoney('12,34,56')).toBeNull()
  })
})

describe('totales', () => {
  it('suma y líneas', () => {
    expect(sumCents([100, 250, 50])).toBe(400)
    expect(lineTotal(890000, 3)).toBe(2670000)
    expect(() => lineTotal(100, 1.5)).toThrow()
  })
  it('descuento a peso entero', () => {
    // $ 8.900 × 3 = $ 26.700; 5 % → $ 25.365
    expect(applyDiscount(2670000, 5)).toEqual({ total: 2536500, discount: 133500 })
    expect(applyDiscount(1000000, 0)).toEqual({ total: 1000000, discount: 0 })
    expect(applyDiscount(1000000, 100)).toEqual({ total: 0, discount: 1000000 })
    // $ 1.001 con 10 % = 900,9 → $ 901
    expect(applyDiscount(100100, 10).total).toBe(90100)
    // 2,5 % de $ 10.000 → $ 9.750
    expect(applyDiscount(1000000, 2.5).total).toBe(975000)
  })
  it('descuento inválido', () => {
    expect(() => applyDiscount(100, -1)).toThrow()
    expect(() => applyDiscount(100, 101)).toThrow()
  })
  it('margen', () => {
    expect(marginPct(890000, 520000)).toBeCloseTo(41.57, 1)
    expect(marginPct(0, 100)).toBe(0)
  })
})
