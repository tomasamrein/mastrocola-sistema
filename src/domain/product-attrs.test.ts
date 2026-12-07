import { describe, expect, it } from 'vitest'
import { composeName, equivKey, formatMeasure, parseMeasure } from './product-attrs'

describe('parseMeasure', () => {
  it('entiende todos los formatos de la planilla', () => {
    const casos: [string, number][] = [
      ['STD', 0], ['std', 0], ['0,25mm/010', 0.25], ['0,25/010', 0.25], ['0,50mm/020', 0.5],
      ['0,75mm/030', 0.75], ['0,80mm/030', 0.8], ['0,30mm/010', 0.3], ['1mm.', 1], ['0.5 mm', 0.5],
    ]
    for (const [txt, mm] of casos) expect(parseMeasure(txt).value, txt).toBe(mm)
  })
  it('acepta números de Excel', () => {
    expect(parseMeasure(0.25).value).toBe(0.25)
    expect(parseMeasure(0).value).toBe(0)
  })
  it('vacío = no aplica, basura = error, rara = aviso', () => {
    expect(parseMeasure('')).toEqual({ value: null })
    expect(parseMeasure(null)).toEqual({ value: null })
    expect(parseMeasure('grande').error).toBeDefined()
    expect(parseMeasure('0,60').warn).toBeDefined()
    expect(parseMeasure('0,25').warn).toBeUndefined()
  })
})

describe('formatMeasure', () => {
  it('muestra STD o milímetros con coma', () => {
    expect(formatMeasure(0)).toBe('STD')
    expect(formatMeasure(0.25)).toBe('0,25 mm')
    expect(formatMeasure(1)).toBe('1,00 mm')
    expect(formatMeasure(null)).toBe('')
  })
})

describe('equivKey', () => {
  it('ignora mayúsculas y el sufijo /5', () => {
    expect(equivKey('20-371/5')).toBe('20-371')
    expect(equivKey(' 20-371 ')).toBe('20-371')
    expect(equivKey('BC222/5A')).toBe('bc222/5a')
    expect(equivKey('')).toBeNull()
    expect(equivKey(null)).toBeNull()
  })
})

describe('composeName', () => {
  it('arma un nombre único con código, tipo, vehículo y medida', () => {
    expect(composeName({ ref: '10-873', type: 'biela', vehicle: 'Renault 1.6 K4M', measure: 0, prefix: 'Cojinete de' }))
      .toBe('10-873 · Cojinete de biela · Renault 1.6 K4M · STD')
    expect(composeName({ ref: 'R951', type: 'biela', vehicle: 'Renault 1.6 K4M', measure: 0.5 }))
      .toBe('R951 · Biela · Renault 1.6 K4M · 0,50 mm')
  })
})
