import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

type PrintFn = (content: ReactNode) => void
const Ctx = createContext<PrintFn>(() => {})
export const usePrint = () => useContext(Ctx)

/** Dibuja el contenido en #printRoot (lo único que se ve al imprimir) y abre el diálogo de impresión. */
export function PrintProvider({ children }: { children: ReactNode }) {
  const [content, setContent] = useState<ReactNode>(null)
  const print = useCallback<PrintFn>((c) => setContent(c), [])

  useEffect(() => {
    if (content === null) return
    const id = requestAnimationFrame(() => {
      window.print()
      setContent(null)
    })
    return () => cancelAnimationFrame(id)
  }, [content])

  const root = typeof document === 'undefined' ? null : document.getElementById('printRoot')
  return (
    <Ctx.Provider value={print}>
      {children}
      {root && content !== null ? createPortal(content, root) : null}
    </Ctx.Provider>
  )
}
