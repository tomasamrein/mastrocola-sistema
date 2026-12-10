import { describe, expect, it } from 'vitest'
import { fold, matchCommands, type Command } from './palette'

const cmds: Command[] = [
  { id: 'deposito', label: 'Depósito', group: 'Ir a' },
  { id: 'pedido', label: 'Pedido sugerido', keywords: 'reponer proveedor', group: 'Acciones' },
  { id: 'conteo', label: 'Contar stock', keywords: 'inventario escanear', group: 'Acciones' },
]

describe('fold', () => {
  it('saca tildes y mayúsculas', () => expect(fold('  Depósito ')).toBe('deposito'))
})

describe('matchCommands', () => {
  it('encuentra sin tildes', () => expect(matchCommands('deposito', cmds).map((c) => c.id)).toEqual(['deposito']))
  it('busca en las palabras clave', () => expect(matchCommands('reponer', cmds).map((c) => c.id)).toEqual(['pedido']))
  it('pide todas las palabras, en cualquier orden', () => {
    expect(matchCommands('stock contar', cmds).map((c) => c.id)).toEqual(['conteo'])
    expect(matchCommands('stock pedido', cmds)).toEqual([])
  })
  it('sin texto devuelve todo', () => expect(matchCommands('  ', cmds)).toHaveLength(3))
})
