import { describe, expect, it } from 'vitest'
import { parseCatalog, toCatalogPayload } from './catalog-import'

describe('parseCatalog · RSF', () => {
  const rows = [
    ['MARCA', 'ARTICULO', 'TIPOTXT', 'DESCRIPCIO', 'PRECIOVTA', 'PRECIOOFER', 'DISPONIBLE', 'CODIGOBAR', 'CODIGORSF', 'FABRICA'],
    ['ACDEL', '25206966', 'FILTROS DE ACEITE LIVIANOS', 'CHEVROLET CRUZE 1.4T / MANN W 7056_', '9571.30', '0.00', 'DISPONIBLE', '197224055258', 'R0163859', '25206966'],
    ['AF', '1041', 'CABLES DE EMBRAGUE LIVIANOS', 'CITROEN XANTIA 2.0 16V', '0.00', '0.00', 'NO DISP', '', 'R0123910', '1041'],
    ['ZNP', '7512', 'POLEAS DE MARCHA LIBRE', 'RENAULT CLIO II', '77085.15', '0.00', 'DISPONIBLE', '7512', 'R0031533', '28633'],
  ]
  const r = parseCatalog(rows)
  it('reconoce la lista y sugiere el proveedor', () => {
    expect(r.preset).toBe('rsf')
    expect(r.supplier).toBe('RSF')
    expect(r.items).toHaveLength(3)
  })
  it('arma el nombre con el rubro (sin LIVIANOS) y las aplicaciones', () => {
    expect(r.items[0]).toMatchObject({ code: '25206966', brand: 'ACDEL', name: 'FILTROS DE ACEITE · CHEVROLET CRUZE 1.4T / MANN W 7056', ean: '197224055258', cost: 9571.3 })
  })
  it('precio 0 = sin precio; códigos cortos no son código de barras', () => {
    expect(r.items[1]!.cost).toBeNull()
    expect(r.items[1]!.ean).toBeNull()
    expect(r.items[2]!.ean).toBeNull()
  })
})

describe('parseCatalog · Andretich', () => {
  const rows = [
    ['Comprar', 'Codigo', 'EAN', 'Descripcion', 'Modelo', 'Medida', 'Alias', 'Marca', 'Familia', 'Precio sin IVA', 'Precio Final', 'IVA', 'Oferta', 'Stock', 'Consultar'],
    ['', '0001106017', '3165143123638', 'ARRANQUE 12V RENAULT MEGANE', 'BOSCH', '', '', 'BOSCH', 'ARRANQUE', '609073.5938', '736979.0485', '21.0', '', '', ''],
    ['', '011/0211', '', 'BUJE ARTICULACION FORD F100', '', '', '', 'MONROE AXIOS', 'BARRA', '11977.07', '14492.25', '21.0', '', '', ''],
  ]
  const r = parseCatalog(rows)
  it('toma el precio sin IVA como costo y redondea a centavos', () => {
    expect(r.preset).toBe('andretich')
    expect(r.items[0]).toMatchObject({ code: '0001106017', ean: '3165143123638', cost: 609073.59, brand: 'BOSCH' })
    expect(r.items[1]).toMatchObject({ code: '011/0211', ean: null, cost: 11977.07 })
  })
})

describe('parseCatalog · Bramco', () => {
  const rows = [
    ['Marca', 'Código', 'Titulo', 'Descripción', 'Precio Venta', 'Precio Lista'],
    ['APLUS', '11493AP', 'BIELETA DE BARRA ESTABILIZADORA', 'BIELETA APLUS', '13394.72', '31516.98'],
    ['VARGA', 'RCLF00340', 'LÍQUIDO DE FRENOS', 'LIQ F VARGA T DOT 3', '0.0', '0.0'],
    ['VARGA', '', 'LÍQUIDO DE FRENOS', 'sin código', '1', '1'],
  ]
  const r = parseCatalog(rows)
  it('usa Precio Lista (no Precio Venta) y no tiene código de barras', () => {
    expect(r.preset).toBe('bramco')
    expect(r.items[0]).toMatchObject({ name: 'BIELETA DE BARRA ESTABILIZADORA · BIELETA APLUS', cost: 31516.98, ean: null })
  })
  it('precio 0 queda sin precio y la fila sin código se saltea con aviso', () => {
    expect(r.items[1]!.cost).toBeNull()
    expect(r.items).toHaveLength(2)
    expect(r.skipped).toEqual([{ row: 4, message: 'Falta el código' }])
  })
  it('el payload no trae datos de más', () => {
    expect(Object.keys(toCatalogPayload(r.items)[0]!)).toEqual(['row', 'code', 'brand', 'name', 'ean', 'cost'])
  })
})

describe('parseCatalog · otra planilla', () => {
  it('usa las columnas reconocidas y exige código', () => {
    const r = parseCatalog([
      ['Código', 'Descripción', 'Marca', 'Precio'],
      ['EF1605', 'ARBOL LEV.TOYOTA 2L', 'AA', '12.500,50'],
      ['', 'Sin código', 'AA', '1'],
    ])
    expect(r.preset).toBe('generic')
    expect(r.supplier).toBeNull()
    expect(r.items).toEqual([{ row: 2, code: 'EF1605', brand: 'AA', name: 'ARBOL LEV.TOYOTA 2L', ean: null, cost: 12500.5 }])
    expect(r.skipped).toHaveLength(1)
  })
})
