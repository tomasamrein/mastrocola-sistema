import { describe, expect, it } from 'vitest'
import { cashTotals, longDay, previousDay, type CashDay } from './cash'

const day: CashDay = {
  date: '2026-12-24',
  sales_cash: 3000, sales_transfer: 2000.5, sales_account: 5000, sales_total: 10000.5, sales_count: 3,
  payments_cash: 1500, payments_transfer: 700, payments_count: 2,
  refunds_cash: 1000, refunds_transfer: 0, returns_account: 0, returns_count: 1,
}

describe('cierre de caja', () => {
  it('efectivo y transferencias = ventas de contado + cobros − reintegros (en centavos)', () => {
    const t = cashTotals(day)
    expect(t.cash).toBe(350000)
    expect(t.transfer).toBe(270050)
    expect(t.collected).toBe(620050)
    expect(t.payments).toBe(220000)
    expect(t.refunds).toBe(100000)
  })
  it('las ventas a cuenta no entran a la caja', () => {
    expect(cashTotals({ ...day, sales_account: 999999 }).collected).toBe(620050)
  })
  it('día anterior, también al cambiar de mes y de año', () => {
    expect(previousDay('2026-12-24')).toBe('2026-12-23')
    expect(previousDay('2026-03-01')).toBe('2026-02-28')
    expect(previousDay('2027-01-01')).toBe('2026-12-31')
  })
  it('fecha larga en castellano', () => {
    expect(longDay('2026-12-24')).toBe('jueves, 24 de diciembre')
  })
})
