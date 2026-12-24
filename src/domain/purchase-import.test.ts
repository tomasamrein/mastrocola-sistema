import { describe, expect, it } from 'vitest'
import { buildPurchaseRows, detectPurchaseColumns, mergeByProduct, resolvePurchase } from './purchase-import'

const sheet = [
  ['ARCORE S.A.', null, null, null],
  ['Factura 0003-00012345', null, null, null],
  ['Código', 'Descripción', 'Cant.', 'Precio unitario', 'Subtotal'],
  ['AR-1001', 'Filtro de aceite', 4, '1.200,50', '4.802,00'],
  [7791234567890, 'Bujía NGK', '2', null, '1.800'],
  ['', '', '', '', ''],
  ['AR-9', 'Sin cantidad', '', '100', ''],
  [null, 'TOTAL', null, null, '6.602,00'],
]

describe('importar compras', () => {
  it('detecta la fila de títulos aunque haya encabezados arriba', () => {
    expect(detectPurchaseColumns(sheet)).toEqual({ headerRow: 2, code: 0, ean: null, name: 1, qty: 2, cost: 3, total: 4 })
    expect(detectPurchaseColumns([['a', 'b'], [1, 2]])).toBeNull()
  })
  it('arma los renglones: costo unitario o total / cantidad, códigos numéricos sin decimales, saltea totales, errores claros', () => {
    const rows = buildPurchaseRows(sheet, detectPurchaseColumns(sheet)!)
    expect(rows.map((r) => [r.line, r.codes, r.qty, r.cost, r.error])).toEqual([
      [4, ['AR-1001'], 4, 120050, null],
      [5, ['7791234567890'], 2, 90000, null],
      [7, ['AR-9'], 0, 10000, 'Cantidad inválida'],
    ])
  })
  it('cruza con los productos y marca faltantes y ambiguos', () => {
    const rows = buildPurchaseRows(sheet, detectPurchaseColumns(sheet)!)
    const res = resolvePurchase(rows, [{ query: 'ar-1001', id: 'p1' }, { query: '7791234567890', id: 'p2' }, { query: '7791234567890', id: 'p3' }])
    expect(res.map((r) => r.kind)).toEqual(['ok', 'ambiguous', 'error'])
    expect(resolvePurchase(rows.slice(0, 1), [])[0]!.kind).toBe('missing')
  })
  it('renglón con cantidad pero sin código es error', () => {
    const rows = buildPurchaseRows([['Código', 'Cant'], ['', 3]], { headerRow: 0, code: 0, ean: null, name: null, qty: 1, cost: null, total: null })
    expect(rows[0]!.error).toBe('Sin código')
  })
  it('junta el mismo producto repetido', () => {
    expect(mergeByProduct([{ productId: 'a', qty: 2, cost: 100 }, { productId: 'b', qty: 1, cost: null }, { productId: 'a', qty: 3, cost: null }]))
      .toEqual([{ productId: 'a', qty: 5, cost: 100 }, { productId: 'b', qty: 1, cost: null }])
  })
})
