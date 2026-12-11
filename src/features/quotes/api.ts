import { supabase } from '@/lib/supabase'

export type QuoteStatus = 'open' | 'expired' | 'converted'
export const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = { open: 'Abierto', expired: 'Vencido', converted: 'Convertido' }

export interface QuoteResult { id: string; number: string; total: number; subtotal: number; discount_pct: number }

export async function createQuote(key: string, clientId: string | null, discountPct: number, items: { product_id: string; qty: number }[]): Promise<QuoteResult> {
  const { data, error } = await supabase.rpc('create_quote', { p_key: key, p_client: clientId, p_discount: discountPct, p_items: items })
  if (error) throw new Error(error.message)
  return data as QuoteResult
}

export interface QuoteDoc {
  id: string
  number: string
  at: string
  valid_until: string
  valid_days: number
  status: QuoteStatus
  age_days: number
  sale: { id: string; number: string } | null
  discount_pct: number
  subtotal: number
  total: number
  client: { id: string; name: string; city: string | null; phone: string | null; cuit: string | null } | null
  items: { product_id: string; name: string; brand: string | null; code: string | null; qty: number; unit_price: number; current_price: number; stock: number; active: boolean }[]
}

export async function getQuote(id: string): Promise<QuoteDoc> {
  const { data, error } = await supabase.rpc('get_quote', { p_id: id })
  if (error) throw new Error(error.message)
  return data as QuoteDoc
}

export type QuoteFilter = 'all' | QuoteStatus
export interface QuoteRow {
  id: string; number: string; at: string; client_id: string | null; client_name: string | null; total: number
  status: QuoteStatus; age_days: number; valid_until: string; sale_number: string | null; total_count: number
}
export async function listQuotes(q: string, status: QuoteFilter, offset = 0, limit = 100): Promise<{ rows: QuoteRow[]; total: number }> {
  const { data, error } = await supabase.rpc('list_quotes', { p_q: q, p_status: status, p_limit: limit, p_offset: offset })
  if (error) throw new Error(error.message)
  const rows = data as QuoteRow[]
  return { rows, total: rows[0]?.total_count ?? 0 }
}

export interface QuotesSummary {
  open_count: number
  open_total: number
  stale: { id: string; number: string; client_name: string; total: number; age_days: number }[]
}
export async function getQuotesSummary(): Promise<QuotesSummary> {
  const { data, error } = await supabase.rpc('quotes_summary')
  if (error) throw new Error(error.message)
  return data as QuotesSummary
}
