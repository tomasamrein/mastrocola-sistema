import type { CashDay } from '@/domain/cash'
import { supabase } from '@/lib/supabase'

/** Cierre de un día ('AAAA-MM-DD'); null = hoy en hora de Buenos Aires. */
export async function getCashDay(date: string | null): Promise<CashDay> {
  const { data, error } = await supabase.rpc('cash_day', { p_date: date })
  if (error) throw new Error(error.message)
  return data as CashDay
}
