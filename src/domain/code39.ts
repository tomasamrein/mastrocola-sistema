/** Code 39: patrón de 9 elementos por carácter (n = angosto, w = ancho), barras en posiciones pares. */
const PATTERNS: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn',
  F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn',
  P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn',
}

export interface Code39 {
  bars: { x: number; w: number }[]
  /** ancho total en unidades, incluye zona de silencio de 10 a cada lado */
  width: number
}

const NARROW = 1
const WIDE = 2.6
const QUIET = 10

export function isCode39Safe(code: string): boolean {
  return code.length > 0 && [...code.toUpperCase()].every((ch) => ch !== '*' && PATTERNS[ch] !== undefined)
}

export function code39(code: string): Code39 {
  if (!isCode39Safe(code)) throw new RangeError(`Code 39 no admite el código "${code}"`)
  const full = `*${code.toUpperCase()}*`
  const bars: Code39['bars'] = []
  let x = QUIET
  for (const ch of full) {
    const p = PATTERNS[ch]!
    for (let i = 0; i < 9; i++) {
      const w = p[i] === 'w' ? WIDE : NARROW
      if (i % 2 === 0) bars.push({ x, w })
      x += w
    }
    x += NARROW // espacio entre caracteres
  }
  return { bars, width: x - NARROW + QUIET }
}
