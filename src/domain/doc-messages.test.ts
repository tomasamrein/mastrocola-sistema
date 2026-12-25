import { describe, expect, it } from 'vitest'
import { paymentMessage, quoteMessage, saleMessage, statementMessage } from './doc-messages'

const clean = (s: string) => s.replace(/ /g, ' ')
const items = [{ name: 'Filtro de aceite', qty: 2, unit_price: 1000.5 }, { name: 'Bujía', qty: 1, unit_price: 2000 }]

describe('mensajes de WhatsApp', () => {
  it('remito a cuenta con descuento y saldo', () => {
    const t = clean(saleMessage('MAS Repuestos', { number: '0001-00000012', total: 3601, subtotal: 4001, discount_pct: 10, payment_type: 'cuenta', balance_after: 15000, client: { name: 'Juan Pérez' }, items }))
    expect(t).toBe([
      'Hola Juan, te paso el remito 0001-00000012 de MAS Repuestos:',
      '• 2 × Filtro de aceite: $ 2.001',
      '• 1 × Bujía: $ 2.000',
      'Descuento 10%',
      'Total: $ 3.601',
      'A cuenta corriente. Saldo de tu cuenta: $ 15.000',
    ].join('\n'))
  })
  it('remito de contado y sin cliente', () => {
    const t = clean(saleMessage('MAS', { number: '1', total: 2000, subtotal: 2000, discount_pct: 0, payment_type: 'contado', balance_after: null, client: null, items: items.slice(1) }))
    expect(t.startsWith('Hola, te paso')).toBe(true)
    expect(t.endsWith('Pagado. ¡Gracias!')).toBe(true)
    expect(t).not.toContain('Descuento')
  })
  it('corta las listas largas', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ name: `P${i}`, qty: 1, unit_price: 1 }))
    const t = quoteMessage('MAS', { number: '1', total: 20, discount_pct: 0, valid_until: '2026-12-31', client: null, items: many })
    expect(t).toContain('… y 5 más')
    expect(t).toContain('Válido hasta el 31/12/2026')
  })
  it('recibo con saldo a favor', () => {
    expect(clean(paymentMessage('MAS', { number: '0001-00000003', amount: 5000, method: 'transferencia', balance_after: -500, client: { name: 'Taller Sur' } })))
      .toBe('Hola Taller, recibimos tu pago de $ 5.000 en transferencia. Recibo 0001-00000003 de MAS.\nSaldo a tu favor: $ 500')
  })
  it('resumen con antigüedad, solo los tramos con deuda', () => {
    const t = clean(statementMessage('MAS', { number: '0001-00000002', balance: 3000, buckets: { d0_15: 1000, d16_30: 0, d31_60: 2000, d60_plus: 0 }, client: { name: 'Ana' } }))
    expect(t).toContain('Saldo: $ 3.000')
    expect(t).toContain('• $ 1.000 de 0 a 15 días')
    expect(t).toContain('• $ 2.000 de 31 a 60 días')
    expect(t).not.toContain('16 a 30')
  })
})
