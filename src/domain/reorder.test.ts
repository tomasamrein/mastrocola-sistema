import { describe, expect, it } from 'vitest'
import { groupBySupplier, orderText, whatsappNumber, whatsappUrl, type ReorderRow } from './reorder'

const row = (o: Partial<ReorderRow>): ReorderRow => ({ product_id: 'p', code: null, name: 'Pastilla', brand: null, stock: 0, min_stock: 2, supplier_id: null, supplier: null, phone: null, suggested: 4, ...o })

describe('groupBySupplier', () => {
  it('agrupa por proveedor y deja "Sin proveedor" al final', () => {
    const g = groupBySupplier([row({ product_id: '1' }), row({ product_id: '2', supplier_id: 's1', supplier: 'Arcore' }), row({ product_id: '3', supplier_id: 's1', supplier: 'Arcore' })])
    expect(g.map((x) => [x.supplier, x.rows.length])).toEqual([['Arcore', 2], ['Sin proveedor', 1]])
  })
})

describe('orderText', () => {
  it('arma el pedido con cantidades, marca y código', () => {
    const t = orderText('Arcore', [row({ product_id: 'a', name: 'Filtro de aceite', brand: 'Mann', code: 'FA-001', suggested: 6 })])
    expect(t).toBe('Hola Arcore, te paso el pedido:\n• 6 × Filtro de aceite (Mann) [FA-001]\nGracias.')
  })
  it('respeta la cantidad editada y omite las que quedan en 0', () => {
    const rows = [row({ product_id: 'a', name: 'A' }), row({ product_id: 'b', name: 'B' })]
    const t = orderText('X', rows, { a: 0, b: 9 })
    expect(t).not.toContain('× A')
    expect(t).toContain('9 × B')
  })
})

describe('whatsappNumber', () => {
  it('normaliza teléfonos argentinos comunes', () => {
    expect(whatsappNumber('342 555-1234')).toBe('5493425551234')
    expect(whatsappNumber('0342 555-1234')).toBe('5493425551234')
    expect(whatsappNumber('+54 9 342 555 1234')).toBe('5493425551234')
    expect(whatsappNumber('342 15 555-1234')).toBe('5493425551234')
  })
  it('devuelve null si no alcanza para armar un número', () => {
    expect(whatsappNumber('555-1234')).toBeNull()
    expect(whatsappNumber(null)).toBeNull()
  })
})

describe('whatsappUrl', () => {
  it('codifica el texto', () => {
    expect(whatsappUrl('3425551234', 'Hola & chau')).toBe('https://wa.me/5493425551234?text=Hola%20%26%20chau')
    expect(whatsappUrl('', 'x')).toBeNull()
  })
})
