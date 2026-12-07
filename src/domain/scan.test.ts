import { describe, expect, it } from 'vitest'
import { looksLikeCode, normalizeScan } from './scan'

describe('normalizeScan', () => {
  it('deja intacto un código bien escrito', () => {
    expect(normalizeScan('CE-001')).toBe('CE-001')
  })
  it('arregla el guion que sale mal con teclado en español', () => {
    expect(normalizeScan("CE'001")).toBe('CE-001')
    expect(normalizeScan('CE_001')).toBe('CE-001')
    expect(normalizeScan('ce–001')).toBe('CE-001')
    expect(normalizeScan("amort'12")).toBe('AMORT-012')
  })
  it('saca los asteriscos de Code 39', () => {
    expect(normalizeScan('*CE-001*')).toBe('CE-001')
  })
  it('completa ceros y respeta códigos largos', () => {
    expect(normalizeScan('CE-1')).toBe('CE-001')
    expect(normalizeScan('JU-1403')).toBe('JU-1403')
  })
  it('no toca códigos de proveedor, estanterías ni otros textos', () => {
    expect(normalizeScan('EF173')).toBe('EF173')
    expect(normalizeScan('A-1')).toBe('A-1')
    expect(normalizeScan('  filtro de aceite ')).toBe('filtro de aceite')
    expect(normalizeScan('7791234567890')).toBe('7791234567890')
  })
})

describe('looksLikeCode', () => {
  it('reconoce códigos completos', () => {
    expect(looksLikeCode('CE-001')).toBe(true)
    expect(looksLikeCode('7791234567890')).toBe(true)
    expect(looksLikeCode('filtro')).toBe(false)
    expect(looksLikeCode('CE-')).toBe(false)
  })
})
