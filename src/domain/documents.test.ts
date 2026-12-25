import { describe, expect, it } from 'vitest'
import { DOC_FILTERS, DOC_KIND_LABEL, docStatus } from './documents'

describe('estado de los documentos', () => {
  it('remitos: cuenta corriente o cobrado con el medio', () => {
    expect(docStatus('remito', 'cuenta', null)).toEqual(['b-low', 'Cuenta corriente'])
    expect(docStatus('remito', 'contado', 'transferencia')).toEqual(['b-ok', 'Cobrado · Transferencia'])
  })
  it('presupuestos: abierto, vencido o convertido', () => {
    expect(docStatus('presupuesto', 'open', null)[1]).toBe('Abierto')
    expect(docStatus('presupuesto', 'expired', null)).toEqual(['b-out', 'Vencido'])
    expect(docStatus('presupuesto', 'converted', null)[1]).toBe('Convertido')
  })
  it('recibos: el anulado se distingue', () => {
    expect(docStatus('recibo', 'vigente', 'efectivo')).toEqual(['b-ok', 'Efectivo'])
    expect(docStatus('recibo', 'anulado', 'efectivo')).toEqual(['b-out', 'Anulado'])
  })
  it('devoluciones: a cuenta o reintegro', () => {
    expect(docStatus('devolucion', 'cuenta', null)[1]).toBe('A cuenta corriente')
    expect(docStatus('devolucion', 'contado', 'efectivo')[1]).toBe('Reintegro · Efectivo')
  })
  it('hay un filtro y un nombre para cada tipo', () => {
    expect(DOC_FILTERS.map((f) => f.key)).toEqual(['all', ...Object.keys(DOC_KIND_LABEL)])
    expect(docStatus('resumen', 'emitido', null)[1]).toBe('Emitido')
  })
})
