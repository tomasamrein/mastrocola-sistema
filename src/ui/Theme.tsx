import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

type Theme = 'light' | 'dark'
const Ctx = createContext<{ theme: Theme; toggle: () => void }>({ theme: 'light', toggle: () => {} })
export const useTheme = () => useContext(Ctx)

function initial(): Theme {
  try {
    const saved = localStorage.getItem('mc-theme')
    if (saved === 'light' || saved === 'dark') return saved
  } catch { /* sin almacenamiento */ }
  return window.matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initial)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  const toggle = useCallback(() => {
    setTheme((t) => {
      const next = t === 'dark' ? 'light' : 'dark'
      try { localStorage.setItem('mc-theme', next) } catch { /* ignorar */ }
      return next
    })
  }, [])
  return <Ctx.Provider value={{ theme, toggle }}>{children}</Ctx.Provider>
}
