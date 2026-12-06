import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { Icon } from './icons'

type ToastType = '' | 'warn' | 'bad'
interface ToastItem { id: number; msg: string; type: ToastType; out: boolean }
interface ToastApi { (msg: string, type?: ToastType): void }

const Ctx = createContext<ToastApi>(() => {})
export const useToast = () => useContext(Ctx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const push = useCallback<ToastApi>((msg, type = '') => {
    const id = Date.now() + Math.random()
    setItems((xs) => [...xs, { id, msg, type, out: false }])
    setTimeout(() => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, out: true } : x))), type ? 5200 : 3600)
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), type ? 5400 : 3800)
  }, [])
  const api = useMemo(() => push, [push])
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.type} ${t.out ? 'out' : ''}`} role="status">
            <Icon name={t.type ? 'alert' : 'check'} />
            <span>{t.msg}</span>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}
