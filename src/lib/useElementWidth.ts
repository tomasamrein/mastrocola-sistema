import { useEffect, useRef, useState } from 'react'

/** Ancho real de un elemento (se actualiza al cambiar el tamaño). Sirve para dibujar SVG en píxeles reales y no achicar el texto. */
export function useElementWidth<T extends HTMLElement>(fallback = 600) {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(fallback)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setWidth(Math.round(el.getBoundingClientRect().width) || fallback)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [fallback])
  return [ref, width] as const
}

/** Ancho y alto reales de un elemento (para gráficos dentro de módulos redimensionables). */
export function useElementSize<T extends HTMLElement>(fallback = { width: 600, height: 220 }) {
  const ref = useRef<T>(null)
  const [size, setSize] = useState(fallback)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const r = el.getBoundingClientRect()
      setSize({ width: Math.round(r.width) || fallback.width, height: Math.round(r.height) || fallback.height })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [fallback.width, fallback.height])
  return [ref, size] as const
}
