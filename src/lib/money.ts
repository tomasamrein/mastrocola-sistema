/**
 * Dinero siempre en centavos enteros (number entero). Nunca float.
 * La base guarda numeric(14,2): se convierte con `toCents` / `fromCents` en el borde.
 * Por decisión de producto, los totales y descuentos se redondean a peso entero.
 */
export type Cents = number

const NBSP = ' '

/** División entera con redondeo half-up (away from zero para negativos). */
export function roundDiv(a: number, b: number): number {
  if (!Number.isInteger(a) || !Number.isInteger(b) || b === 0) {
    throw new RangeError(`roundDiv necesita enteros y divisor distinto de 0 (${a}/${b})`)
  }
  const sign = a < 0 !== b < 0 ? -1 : 1
  const x = Math.abs(a)
  const y = Math.abs(b)
  return sign * Math.floor((2 * x + y) / (2 * y))
}

/** Pesos (con hasta 2 decimales, como viene de numeric(14,2)) → centavos. */
export function toCents(pesos: number | string): Cents {
  const n = typeof pesos === 'string' ? Number(pesos) : pesos
  if (!Number.isFinite(n)) throw new RangeError(`Importe inválido: ${pesos}`)
  // toPrecision(15) elimina el ruido binario (1.005 * 100 = 100.49999999999999) antes de redondear
  return Math.round(Number((n * 100).toPrecision(15)))
}

/** Centavos → pesos para mandar a la base (numeric(14,2)). */
export function fromCents(cents: Cents): number {
  return cents / 100
}

/**
 * Lee un importe tal como lo escribe una persona en Argentina o viene de Excel:
 * "1.234,56", "1234,5", "1234.56", "$ 12.500", "12.500" (miles). Devuelve centavos o null.
 */
export function parseMoney(text: string | number | null | undefined): Cents | null {
  if (text == null) return null
  if (typeof text === 'number') return Number.isFinite(text) ? toCents(text) : null
  let s = text.replace(/[\s $]/g, '')
  if (!s) return null
  const negative = s.startsWith('-')
  if (negative) s = s.slice(1)
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const cents = toCents(s)
  return negative ? -cents : cents
}

/** "$ 1.234.567" con espacio no cortable. Negativos: "-$ 1.234". Sin decimales por defecto. */
export function formatMoney(cents: Cents, opts: { decimals?: 0 | 2 } = {}): string {
  const decimals = opts.decimals ?? 0
  const negative = cents < 0
  const abs = Math.abs(cents)
  const pesos = decimals === 0 ? roundDiv(abs, 100) : Math.floor(abs / 100)
  const grouped = String(pesos).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const frac = decimals === 2 ? ',' + String(abs % 100).padStart(2, '0') : ''
  return `${negative && (pesos > 0 || frac !== ',00') ? '-' : ''}$${NBSP}${grouped}${frac}`
}

/** Suma segura de centavos. */
export function sumCents(values: readonly Cents[]): Cents {
  return values.reduce((a, b) => a + b, 0)
}

/** Subtotal de una línea: precio unitario (centavos) × cantidad entera. */
export function lineTotal(unit: Cents, qty: number): Cents {
  if (!Number.isInteger(qty)) throw new RangeError('La cantidad debe ser entera')
  return unit * qty
}

/**
 * Total luego de un descuento porcentual (admite hasta 2 decimales, ej. 2,5 %),
 * redondeado a peso entero half-up. Misma regla que la base de datos.
 */
export function applyDiscount(subtotal: Cents, pct: number): { discount: Cents; total: Cents } {
  const bps = Math.round(pct * 100)
  if (bps < 0 || bps > 10000) throw new RangeError('El descuento debe estar entre 0 y 100')
  const total = roundDiv(subtotal * (10000 - bps), 1_000_000) * 100
  return { total, discount: subtotal - total }
}

/** Margen en % sobre el precio (0 si no hay precio). */
export function marginPct(price: Cents, cost: Cents): number {
  return price > 0 ? ((price - cost) / price) * 100 : 0
}
