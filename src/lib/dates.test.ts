import { describe, expect, it } from 'vitest'
import { arDate, arHour, greeting } from './dates'

describe('dates (Buenos Aires)', () => {
  // 02:30 UTC = 23:30 del día anterior en Buenos Aires (UTC-3).
  const lateNight = new Date('2026-12-10T02:30:00Z')
  it('usa la hora de Buenos Aires, no la de la PC', () => {
    expect(arHour(lateNight)).toBe(23)
    expect(arDate(lateNight)).toBe('2026-12-09')
  })
  it('saluda según la hora', () => {
    expect(greeting(new Date('2026-12-10T12:00:00Z'))).toBe('Buen día')
    expect(greeting(new Date('2026-12-10T18:00:00Z'))).toBe('Buenas tardes')
    expect(greeting(lateNight)).toBe('Buenas noches')
  })
})
