import { describe, expect, it } from 'vitest'
import { looksLikeCode, normalizeScan } from './scan'

describe('normalizeScan', () => {
  it('deja intacto un código bien escrito', () => {
    expect(normalizeScan('REP-0001')).toBe('REP-0001')
  })
  it('arregla el guion que sale mal con teclado en español', () => {
    expect(normalizeScan("REP'0001")).toBe('REP-0001')
    expect(normalizeScan('REP_0001')).toBe('REP-0001')
    expect(normalizeScan('rep0001')).toBe('REP-0001')
    expect(normalizeScan('rep 0001')).toBe('REP-0001')
    expect(normalizeScan('REP–0001')).toBe('REP-0001')
  })
  it('saca los asteriscos de Code 39', () => {
    expect(normalizeScan('*REP-0001*')).toBe('REP-0001')
  })
  it('completa ceros y respeta códigos largos', () => {
    expect(normalizeScan('REP-1')).toBe('REP-0001')
    expect(normalizeScan('REP-12345')).toBe('REP-12345')
  })
  it('no toca otros textos', () => {
    expect(normalizeScan('  filtro de aceite ')).toBe('filtro de aceite')
    expect(normalizeScan('7791234567890')).toBe('7791234567890')
  })
})

describe('looksLikeCode', () => {
  it('reconoce códigos completos', () => {
    expect(looksLikeCode('REP-0001')).toBe(true)
    expect(looksLikeCode('7791234567890')).toBe(true)
    expect(looksLikeCode('filtro')).toBe(false)
    expect(looksLikeCode('REP-')).toBe(false)
  })
})
