import { toCents } from '@/lib/money'

/** Lo que devuelve cash_day (importes en pesos, como numeric de la base). */
export interface CashDay {
  date: string
  sales_cash: number; sales_transfer: number; sales_account: number; sales_total: number; sales_count: number
  payments_cash: number; payments_transfer: number; payments_count: number
  refunds_cash: number; refunds_transfer: number; returns_account: number; returns_count: number
}

export interface CashTotals { cash: number; transfer: number; collected: number; payments: number; refunds: number }

/** Totales del cierre en centavos: lo que tendría que haber en la caja y en el banco. */
export function cashTotals(c: CashDay): CashTotals {
  const cash = toCents(c.sales_cash) + toCents(c.payments_cash) - toCents(c.refunds_cash)
  const transfer = toCents(c.sales_transfer) + toCents(c.payments_transfer) - toCents(c.refunds_transfer)
  return {
    cash, transfer, collected: cash + transfer,
    payments: toCents(c.payments_cash) + toCents(c.payments_transfer),
    refunds: toCents(c.refunds_cash) + toCents(c.refunds_transfer),
  }
}

/** Día anterior a una fecha 'AAAA-MM-DD', sin depender de la zona horaria del equipo. */
export function previousDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10)
}

/** "martes 24 de diciembre" a partir de 'AAAA-MM-DD'. */
export function longDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
}
