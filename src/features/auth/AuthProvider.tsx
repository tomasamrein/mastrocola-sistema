import type { Session } from '@supabase/supabase-js'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '@/lib/supabase'

interface AuthState { session: Session | null; ready: boolean }
const Ctx = createContext<AuthState>({ session: null, ready: false })
export const useAuth = () => useContext(Ctx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, ready: false })
  useEffect(() => {
    let alive = true
    supabase.auth.getSession().then(({ data }) => alive && setState({ session: data.session, ready: true }))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => setState({ session, ready: true }))
    return () => {
      alive = false
      sub.subscription.unsubscribe()
    }
  }, [])
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>
}
