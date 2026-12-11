import { describe, expect, it } from 'vitest'
import {
  GRID_COLS, WIDGETS, addWidget, applyGridLayout, availableWidgets, defaultLayout, flowLayout, normalizeLayout,
  readingOrder, removeWidget, sameLayout,
} from './dashboard'

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

describe('diseño de fábrica', () => {
  it('entra en la grilla y no superpone módulos', () => {
    const l = defaultLayout()
    expect(l.items.length).toBeGreaterThan(5)
    for (const it of l.items) expect(it.x + it.w).toBeLessThanOrEqual(GRID_COLS)
    for (let a = 0; a < l.items.length; a++) for (let b = a + 1; b < l.items.length; b++) expect(overlaps(l.items[a]!, l.items[b]!)).toBe(false)
  })
  it('pasa a otra fila cuando no entra', () => {
    const l = flowLayout(['vendido_hoy', 'ganancia_hoy', 'por_cobrar', 'para_reponer', 'productos'])
    expect(l.items[3]).toMatchObject({ x: 9, y: 0 })
    expect(l.items[4]).toMatchObject({ x: 0, y: 3 })
  })
})

describe('normalizeLayout', () => {
  it('con basura devuelve el diseño de fábrica', () => {
    for (const bad of [null, undefined, 5, 'x', {}, { items: 'no' }]) expect(normalizeLayout(bad)).toEqual(defaultLayout())
  })
  it('descarta módulos desconocidos y repetidos', () => {
    const l = normalizeLayout({ items: [{ i: 'vendido_hoy', x: 0, y: 0, w: 3, h: 3 }, { i: 'fantasma', x: 0, y: 0, w: 3, h: 3 }, { i: 'vendido_hoy', x: 6, y: 0, w: 3, h: 3 }] })
    expect(l.items).toHaveLength(1)
    expect(l.items[0]).toMatchObject({ i: 'vendido_hoy', x: 0 })
  })
  it('corrige tamaños y posiciones fuera de rango', () => {
    const l = normalizeLayout({ items: [{ i: 'ventas_dia', x: 99, y: -4, w: 50, h: 1 }, { i: 'vendido_hoy', x: 'a', y: 2.6, w: null, h: 0 }] })
    const v = l.items.find((i) => i.i === 'ventas_dia')!
    expect(v.w).toBe(GRID_COLS)
    expect(v.x).toBe(0)
    expect(v.y).toBe(0)
    expect(v.h).toBeGreaterThanOrEqual(4)
    const t = l.items.find((i) => i.i === 'vendido_hoy')!
    expect(t).toMatchObject({ x: 0, y: 3, w: 3, h: 3 })
  })
  it('respeta un diseño vacío (el usuario sacó todo) y no reagrega módulos', () => {
    expect(normalizeLayout({ items: [] }).items).toEqual([])
  })
  it('un módulo nuevo del catálogo no se mete solo', () => {
    const l = normalizeLayout({ items: [{ i: 'acciones', x: 0, y: 0, w: 12, h: 2 }] })
    expect(l.items).toHaveLength(1)
    expect(availableWidgets(l).length).toBe(WIDGETS.length - 1)
  })
})

describe('agregar, quitar y mover', () => {
  it('agrega abajo de todo y no duplica', () => {
    const base = flowLayout(['acciones', 'ventas_dia'])
    const l = addWidget(base, 'actividad')
    const a = l.items.find((i) => i.i === 'actividad')!
    expect(a.x).toBe(0)
    expect(a.y).toBe(2 + 6)
    expect(addWidget(l, 'actividad')).toBe(l)
  })
  it('quitar deja el módulo disponible', () => {
    const l = removeWidget(defaultLayout(), 'actividad')
    expect(l.items.some((i) => i.i === 'actividad')).toBe(false)
    expect(availableWidgets(l).map((w) => w.id)).toContain('actividad')
  })
  it('aplica lo que devuelve la grilla y detecta cambios', () => {
    const l = defaultLayout()
    const moved = applyGridLayout(l, [{ i: 'acciones', x: 0, y: 5, w: 12, h: 2 }])
    expect(moved.items.find((i) => i.i === 'acciones')!.y).toBe(5)
    expect(sameLayout(l, moved)).toBe(false)
    expect(sameLayout(l, applyGridLayout(l, []))).toBe(true)
  })
  it('orden de lectura para pantallas angostas', () => {
    const o = readingOrder([{ i: 'a' as never, x: 6, y: 0, w: 3, h: 1 }, { i: 'b' as never, x: 0, y: 2, w: 3, h: 1 }, { i: 'c' as never, x: 0, y: 0, w: 3, h: 1 }])
    expect(o.map((i) => i.i)).toEqual(['c', 'a', 'b'])
  })
})
