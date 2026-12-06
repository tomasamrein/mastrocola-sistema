import { describe, expect, it } from 'vitest'
import { code39, isCode39Safe } from './code39'

describe('code39', () => {
  it('acepta los códigos del sistema', () => {
    expect(isCode39Safe('REP-0001')).toBe(true)
    expect(isCode39Safe('rep-0001')).toBe(true)
    expect(isCode39Safe('REP_1')).toBe(false)
    expect(isCode39Safe('')).toBe(false)
  })
  it('genera 5 barras por carácter incluyendo * de inicio y fin', () => {
    // REP-0001 = 8 caracteres + 2 asteriscos = 10 caracteres × 5 barras
    expect(code39('REP-0001').bars).toHaveLength(50)
  })
  it('las barras no se superponen y entran en el ancho', () => {
    const { bars, width } = code39('REP-0123')
    for (let i = 1; i < bars.length; i++) expect(bars[i]!.x).toBeGreaterThanOrEqual(bars[i - 1]!.x + bars[i - 1]!.w)
    const last = bars[bars.length - 1]!
    expect(last.x + last.w + 10).toBeLessThanOrEqual(width)
  })
  it('rechaza caracteres no soportados', () => {
    expect(() => code39('A*B')).toThrow()
  })
})
