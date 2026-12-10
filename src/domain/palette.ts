export interface Command {
  id: string
  label: string
  /** Palabras extra con las que también se encuentra (sin tildes). */
  keywords?: string
  group: 'Ir a' | 'Acciones'
}

/** Minúsculas y sin tildes, para que "deposito" encuentre "Depósito". */
export const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** Comandos que contienen todas las palabras escritas (en cualquier orden). Sin texto, devuelve todos. */
export function matchCommands(query: string, commands: Command[]): Command[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return commands
  return commands.filter((c) => {
    const hay = fold(`${c.label} ${c.keywords ?? ''}`)
    return words.every((w) => hay.includes(w))
  })
}
