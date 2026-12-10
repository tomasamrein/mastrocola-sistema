import { describe, expect, it } from 'vitest'
import { creditUse, formatCuit, isValidCuit, withRunningBalance } from './clients'

describe('isValidCuit', () => {
  it('acepta uno válido, con o sin guiones', () => {
    expect(isValidCuit('20-12345678-6')).toBe(true)
    expect(isValidCuit('20123456786')).toBe(true)
  })
  it('rechaza dígito verificador incorrecto y largos raros', () => {
    expect(isValidCuit('20-12345678-5')).toBe(false)
    expect(isValidCuit('123')).toBe(false)
    expect(isValidCuit('')).toBe(false)
  })
})

describe('formatCuit', () => {
  it('pone los guiones', () => expect(formatCuit('20123456786')).toBe('20-12345678-6'))
  it('deja como está lo que no es un CUIT completo', () => expect(formatCuit('2012')).toBe('2012'))
})

describe('creditUse', () => {
  it('sin límite no alerta', () => expect(creditUse(500000, 0)).toEqual({ pct: 0, state: 'none', available: null }))
  it('ok, cerca y pasado del límite', () => {
    expect(creditUse(100000, 1000000).state).toBe('ok')
    expect(creditUse(800000, 1000000).state).toBe('near')
    const over = creditUse(1200000, 1000000)
    expect(over.state).toBe('over')
    expect(over.available).toBe(-200000)
  })
  it('saldo a favor no da porcentaje negativo', () => expect(creditUse(-5000, 1000000).pct).toBe(0))
})

describe('withRunningBalance', () => {
  it('acumula el saldo en orden cronológico', () => {
    const r = withRunningBalance([
      { at: '2026-12-05', description: 'Pago', debit: 0, credit: 30000 },
      { at: '2026-12-01', description: 'Saldo inicial', debit: 100000, credit: 0 },
    ])
    expect(r.map((x) => x.balance)).toEqual([100000, 70000])
    expect(r[0]!.description).toBe('Saldo inicial')
  })
})
