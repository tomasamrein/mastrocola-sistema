import { supabase } from '@/lib/supabase'

export type PayType = 'contado' | 'cuenta'
export type PayMethod = 'efectivo' | 'transferencia'
export const METHOD_LABEL: Record<PayMethod, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia' }

export interface SaleResult {
  id: string
  number: string
  total: number
  subtotal: number
  discount_pct: number
  balance_after: number | null
  over_limit: boolean
  items: { product_id: string; name: string; qty: number; unit_price: number; stock_after: number; min_stock: number }[]
}

/** La venta pasaría el límite de crédito del cliente: hace falta que el dueño la autorice. */
export class CreditLimitError extends Error {
  constructor(message: string, readonly limit: number, readonly after: number, readonly balance: number) { super(message) }
}

export interface CreateSaleInput {
  key: string
  clientId: string | null
  payType: PayType
  method: PayMethod | null
  discountPct: number
  items: { product_id: string; qty: number }[]
  allowOverLimit?: boolean
  /** presupuesto del que sale la venta (queda marcado como convertido) */
  quoteId?: string
}

export async function createSale(i: CreateSaleInput): Promise<SaleResult> {
  const { data, error } = await supabase.rpc('create_sale', {
    p_key: i.key, p_client: i.clientId, p_payment_type: i.payType, p_method: i.method, p_discount: i.discountPct,
    p_items: i.items, p_allow_over_limit: i.allowOverLimit ?? false, p_quote_id: i.quoteId ?? null,
  })
  if (error) {
    if (error.hint === 'credit_limit_exceeded') {
      const d = JSON.parse(error.details ?? '{}') as { limit?: number; after?: number; balance?: number }
      throw new CreditLimitError(error.message, d.limit ?? 0, d.after ?? 0, d.balance ?? 0)
    }
    throw new Error(error.message)
  }
  return data as SaleResult
}

export interface PaymentResult { id: string; number: string; amount: number; balance_before: number; balance_after: number; in_favor: number }

export async function registerPayment(key: string, clientId: string, amount: number, method: PayMethod, note: string): Promise<PaymentResult> {
  const { data, error } = await supabase.rpc('register_payment', { p_key: key, p_client: clientId, p_amount: amount, p_method: method, p_note: note || null })
  if (error) throw new Error(error.message)
  return data as PaymentResult
}

export interface SaleDoc {
  id: string
  number: string
  at: string
  payment_type: PayType
  payment_method: PayMethod | null
  discount_pct: number
  subtotal: number
  total: number
  balance_after: number | null
  client: { id: string; name: string; city: string | null; phone: string | null; cuit: string | null } | null
  items: { sale_item_id: number; name: string; brand: string | null; code: string | null; qty: number; unit_price: number; returned: number }[]
  returns: { id: string; number: string; at: string; total: number }[]
}

export async function getSale(id: string): Promise<SaleDoc> {
  const { data, error } = await supabase.rpc('get_sale', { p_id: id })
  if (error) throw new Error(error.message)
  return data as SaleDoc
}

export interface ClientSale { id: string; number: string; at: string; payment_type: PayType; payment_method: PayMethod | null; total: number; units: number; summary: string }
export async function listClientSales(id: string, limit = 30): Promise<ClientSale[]> {
  const { data, error } = await supabase.rpc('client_sales', { p_id: id, p_limit: limit })
  if (error) throw new Error(error.message)
  return data as ClientSale[]
}

export interface ClientProduct { product_id: string; name: string; units: number; revenue: number; last_at: string }
export async function listClientProducts(id: string, limit = 10): Promise<ClientProduct[]> {
  const { data, error } = await supabase.rpc('client_products', { p_id: id, p_limit: limit })
  if (error) throw new Error(error.message)
  return data as ClientProduct[]
}

export interface PaymentDoc {
  id: string
  number: string
  at: string
  amount: number
  method: PayMethod
  note: string | null
  balance_after: number | null
  client: { id: string; name: string; city: string | null; phone: string | null; cuit: string | null }
  voided: { at: string; reason: string } | null
}
export async function getPayment(id: string): Promise<PaymentDoc> {
  const { data, error } = await supabase.rpc('get_payment', { p_id: id })
  if (error) throw new Error(error.message)
  return data as PaymentDoc
}

export interface VoidResult { id: string; number: string; amount: number; balance_after: number }
export async function voidPayment(key: string, paymentId: string, reason: string): Promise<VoidResult> {
  const { data, error } = await supabase.rpc('void_payment', { p_key: key, p_payment: paymentId, p_reason: reason })
  if (error) throw new Error(error.message)
  return data as VoidResult
}
