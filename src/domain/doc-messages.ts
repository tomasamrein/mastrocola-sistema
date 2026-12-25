import { formatMoney, toCents } from '@/lib/money'

/** Textos para mandar un documento por WhatsApp (wa.me). Importes en pesos, como vienen de la base. */

const money = (pesos: number) => formatMoney(toCents(pesos))
const dmy = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')
const hello = (name: string | null | undefined) => (name ? `Hola ${name.split(' ')[0]}` : 'Hola')
const MAX_LINES = 15

interface Line { name: string; qty: number; unit_price: number }
function itemLines(items: Line[]): string[] {
  const out = items.slice(0, MAX_LINES).map((i) => `• ${i.qty} × ${i.name}: ${money(i.qty * i.unit_price)}`)
  if (items.length > MAX_LINES) out.push(`… y ${items.length - MAX_LINES} más`)
  return out
}
const balanceLine = (b: number | null) =>
  b === null ? null : b > 0 ? `Saldo de tu cuenta: ${money(b)}` : b < 0 ? `Saldo a tu favor: ${money(-b)}` : 'Tu cuenta quedó al día.'

export function saleMessage(biz: string, s: {
  number: string; total: number; subtotal: number; discount_pct: number; payment_type: 'contado' | 'cuenta'; balance_after: number | null
  client: { name: string } | null; items: Line[]
}): string {
  return [
    `${hello(s.client?.name)}, te paso el remito ${s.number} de ${biz}:`,
    ...itemLines(s.items),
    s.discount_pct > 0 ? `Descuento ${s.discount_pct}%` : null,
    `Total: ${money(s.total)}`,
    s.payment_type === 'cuenta' ? `A cuenta corriente. ${balanceLine(s.balance_after) ?? ''}`.trim() : 'Pagado. ¡Gracias!',
  ].filter(Boolean).join('\n')
}

export function quoteMessage(biz: string, q: {
  number: string; total: number; discount_pct: number; valid_until: string; client: { name: string } | null; items: Line[]
}): string {
  return [
    `${hello(q.client?.name)}, te paso el presupuesto ${q.number} de ${biz}:`,
    ...itemLines(q.items),
    q.discount_pct > 0 ? `Descuento ${q.discount_pct}%` : null,
    `Total: ${money(q.total)}`,
    `Válido hasta el ${dmy(q.valid_until)}. Precios sujetos a variación.`,
  ].filter(Boolean).join('\n')
}

export function paymentMessage(biz: string, p: {
  number: string; amount: number; method: 'efectivo' | 'transferencia'; balance_after: number | null; client: { name: string }
}): string {
  return [
    `${hello(p.client.name)}, recibimos tu pago de ${money(p.amount)} en ${p.method}. Recibo ${p.number} de ${biz}.`,
    balanceLine(p.balance_after),
  ].filter(Boolean).join('\n')
}

export function statementMessage(biz: string, s: {
  number?: string; balance: number; buckets: { d0_15: number; d16_30: number; d31_60: number; d60_plus: number }; client: { name: string }
}): string {
  const b = s.buckets
  const tramos = ([['de 0 a 15 días', b.d0_15], ['de 16 a 30 días', b.d16_30], ['de 31 a 60 días', b.d31_60], ['de más de 60 días', b.d60_plus]] as const)
    .filter(([, v]) => Number(v) > 0).map(([l, v]) => `• ${money(Number(v))} ${l}`)
  return [
    `${hello(s.client.name)}, te paso el resumen de tu cuenta${s.number ? ` ${s.number}` : ''} en ${biz}.`,
    s.balance > 0 ? `Saldo: ${money(s.balance)}` : s.balance < 0 ? `Saldo a tu favor: ${money(-s.balance)}` : 'Tu cuenta está al día.',
    ...(tramos.length ? ['Antigüedad de la deuda:', ...tramos] : []),
  ].join('\n')
}
