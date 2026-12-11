import { supabase } from '@/lib/supabase'
import type { PayMethod, PayType } from '../sales/api'

export interface ReturnResult { id: string; number: string; total: number; refund_type: PayType; refund_method: PayMethod | null; balance_after: number | null }

export async function createReturn(key: string, saleId: string, items: { sale_item_id: number; qty: number }[], reason: string, refundMethod: PayMethod | null): Promise<ReturnResult> {
  const { data, error } = await supabase.rpc('create_return', { p_key: key, p_sale: saleId, p_items: items, p_reason: reason, p_refund_method: refundMethod })
  if (error) throw new Error(error.message)
  return data as ReturnResult
}

export interface ReturnDoc {
  id: string
  number: string
  at: string
  reason: string
  refund_type: PayType
  refund_method: PayMethod | null
  subtotal: number
  total: number
  balance_after: number | null
  discount_pct: number
  sale: { id: string; number: string; at: string }
  client: { id: string; name: string; city: string | null; phone: string | null; cuit: string | null } | null
  items: { name: string; code: string | null; qty: number; unit_price: number }[]
}
export async function getReturn(id: string): Promise<ReturnDoc> {
  const { data, error } = await supabase.rpc('get_return', { p_id: id })
  if (error) throw new Error(error.message)
  return data as ReturnDoc
}
