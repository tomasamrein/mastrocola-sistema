import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { defaultLayout, normalizeLayout, sameLayout, type DashboardLayout } from '@/domain/dashboard'
import { useAuth } from '../auth/AuthProvider'
import { getDashboardLayout, getDashboardMoney, getSalesSeries, resetDashboardLayout, saveDashboardLayout } from './api'

export const useDashboardMoney = () => useQuery({ queryKey: ['dashboard-money'], queryFn: getDashboardMoney, refetchOnWindowFocus: true })
export const useSalesSeries = (days: number) => useQuery({ queryKey: ['dashboard-series', days], queryFn: () => getSalesSeries(days) })

const cacheKey = (uid: string) => `mastrocola.inicio.v1.${uid}`
function readCache(uid: string | undefined): DashboardLayout | null {
  if (!uid) return null
  try {
    const raw = localStorage.getItem(cacheKey(uid))
    return raw ? normalizeLayout(JSON.parse(raw)) : null
  } catch { return null }
}
function writeCache(uid: string | undefined, l: DashboardLayout | null) {
  if (!uid) return
  try { if (l) localStorage.setItem(cacheKey(uid), JSON.stringify(l)); else localStorage.removeItem(cacheKey(uid)) } catch { /* sin espacio: no pasa nada */ }
}

/**
 * Diseño del Inicio de este usuario. Fuente de verdad: la base. Para que no parpadee al abrir, se muestra
 * antes la copia guardada en el navegador. Los cambios se guardan solos (con una pequeña espera para no guardar mientras se arrastra).
 */
export function useDashboardLayout() {
  const uid = useAuth().session?.user.id
  const qc = useQueryClient()
  const server = useQuery({
    queryKey: ['dashboard-layout', uid],
    enabled: !!uid,
    staleTime: Infinity,
    queryFn: async () => {
      const raw = await getDashboardLayout()
      return raw ? normalizeLayout(raw) : null
    },
  })
  const [draft, setDraft] = useState<DashboardLayout | null>(null)
  const [cached] = useState(() => readCache(uid))
  const [saveError, setSaveError] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<DashboardLayout | null>(null)

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    const next = pending.current
    if (!next || !uid) return
    pending.current = null
    try {
      await saveDashboardLayout(uid, next)
      qc.setQueryData(['dashboard-layout', uid], next)
      setSaveError(false)
    } catch {
      setSaveError(true)
      pending.current = pending.current ?? next
    }
  }, [uid, qc])

  const change = useCallback((next: DashboardLayout) => {
    setDraft(next)
    writeCache(uid, next)
    pending.current = next
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 700)
  }, [uid, flush])

  // Al salir de la pantalla no se pierde lo último que se movió.
  useEffect(() => () => { void flush() }, [flush])

  const reset = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    pending.current = null
    const base = defaultLayout()
    setDraft(base)
    writeCache(uid, null)
    if (uid) {
      try { await resetDashboardLayout(uid); qc.setQueryData(['dashboard-layout', uid], null); setSaveError(false) } catch { setSaveError(true) }
    }
  }, [uid, qc])

  const loaded = server.isSuccess || server.isError
  const layout = draft ?? (loaded ? (server.data ?? cached ?? defaultLayout()) : cached)
  return {
    /** null = todavía cargando y sin copia local */
    layout,
    loading: !layout,
    saveError,
    change,
    flush,
    reset,
    changed: !!layout && !sameLayout(layout, defaultLayout()),
  }
}
