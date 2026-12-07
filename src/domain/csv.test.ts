import { describe, expect, it } from 'vitest'
import { decodeCsv, parseCsv } from './csv'

describe('parseCsv', () => {
  it('lee comillas con coma adentro y mantiene las celdas vacías', () => {
    const rows = parseCsv('Marca,Codigo,Supermedida,Precio\nAA,EF23051,"0,50 MM",80327.12\nAA,EF173,,107765.32\n')
    expect(rows).toEqual([['Marca', 'Codigo', 'Supermedida', 'Precio'], ['AA', 'EF23051', '0,50 MM', '80327.12'], ['AA', 'EF173', '', '107765.32']])
  })
  it('detecta el punto y coma, el BOM y los saltos de Windows', () => {
    expect(parseCsv('\uFEFFProducto;Precio\r\nFiltro;"1.234,50"\r\n')).toEqual([['Producto', 'Precio'], ['Filtro', '1.234,50']])
  })
  it('comillas escapadas y saltos de línea dentro de una celda', () => {
    expect(parseCsv('a,b\n"dice ""hola""","dos\nlíneas"')).toEqual([['a', 'b'], ['dice "hola"', 'dos\nlíneas']])
  })
  it('ignora las líneas vacías y no pierde la última sin salto', () => {
    expect(parseCsv('a,b\n\n1,2')).toEqual([['a', 'b'], ['1', '2']])
  })
})

describe('decodeCsv', () => {
  it('cae a Windows-1252 si no es UTF-8', () => {
    expect(decodeCsv(new Uint8Array([0x42, 0x75, 0x6a, 0xed, 0x61]).buffer)).toBe('Bujía')
    expect(decodeCsv(new TextEncoder().encode('Bujía').buffer as ArrayBuffer)).toBe('Bujía')
  })
})
