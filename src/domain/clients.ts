import type { Cents } from '@/lib/money'

/** CUIT/CUIL: 11 dígitos con dígito verificador (módulo 11). Acepta guiones y espacios. */
export function isValidCuit(raw: string): boolean {
  const d = raw.replace(/\D/g, '')
  if (d.length !== 11) return false
  const w = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]
  const sum = w.reduce((a, x, i) => a + x * Number(d[i]), 0)
  const rest = 11 - (sum % 11)
  const dv = rest === 11 ? 0 : rest
  return dv !== 10 && dv === Number(d[10])
}

/** "20123456786" → "20-12345678-6". Si no tiene 11 dígitos, lo deja como vino. */
export function formatCuit(raw: string | null | undefined): string {
  const d = (raw ?? '').replace(/\D/g, '')
  return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : (raw ?? '')
}

export type CreditState = 'none' | 'ok' | 'near' | 'over'

/** Uso del crédito. Límite 0 = sin límite definido (no alerta). "near" desde el 80 %. */
export function creditUse(balance: Cents, limit: Cents): { pct: number; state: CreditState; available: Cents | null } {
  if (limit <= 0) return { pct: 0, state: 'none', available: null }
  const pct = Math.max(0, (balance / limit) * 100)
  return { pct, state: balance > limit ? 'over' : pct >= 80 ? 'near' : 'ok', available: limit - balance }
}

export interface LedgerLine {
  at: string
  description: string
  debit: Cents
  credit: Cents
}

/** Movimientos en orden cronológico con el saldo después de cada uno. */
export function withRunningBalance<T extends LedgerLine>(lines: T[]): (T & { balance: Cents })[] {
  let acc = 0
  return [...lines]
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((l) => {
      acc += l.debit - l.credit
      return { ...l, balance: acc }
    })
}
