import { supabase } from '@/lib/supabase'
import type { DashboardLayout } from '@/domain/dashboard'

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

// ---- diseño guardado (una fila por usuario, protegida con RLS) ----
export async function getDashboardLayout(): Promise<unknown | null> {
  const row = unwrap(await supabase.from('dashboard_layouts').select('layout').maybeSingle()) as { layout: unknown } | null
  return row?.layout ?? null
}

export async function saveDashboardLayout(userId: string, layout: DashboardLayout): Promise<void> {
  unwrap(await supabase.from('dashboard_layouts').upsert({ user_id: userId, layout, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }))
}

export async function resetDashboardLayout(userId: string): Promise<void> {
  unwrap(await supabase.from('dashboard_layouts').delete().eq('user_id', userId))
}

// ---- plata y movimiento (importes en pesos, como vienen de la base) ----
export interface SeriesDay { day: string; ventas: number; costo: number; n: number }
export async function getSalesSeries(days: number): Promise<SeriesDay[]> {
  return unwrap(await supabase.rpc('dashboard_sales_series', { p_days: days })) as SeriesDay[]
}

export interface DashboardMoney {
  today: { ventas: number; costo: number; n: number }
  receivable: { total: number; accounts: number; overdue_accounts: number }
  debtors: { id: string; name: string; balance: number; oldest_days: number | null }[]
  top_products: { id: string; name: string; units: number }[]
  activity: { at: string; kind: 'sale' | 'payment' | 'return'; id: string; title: string; sub: string; amount: number }[]
}
export async function getDashboardMoney(): Promise<DashboardMoney> {
  return unwrap(await supabase.rpc('dashboard_money')) as DashboardMoney
}
