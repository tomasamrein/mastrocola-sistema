import { supabase } from '@/lib/supabase'

export type ClientFilter = 'all' | 'debt' | 'overdue' | 'over' | 'idle' | 'archived'

export interface ClientRow {
  id: string
  name: string
  city: string | null
  phone: string | null
  cuit: string | null
  credit_limit: number
  balance: number
  overdue: number
  oldest_days: number | null
  over_limit: boolean
  active: boolean
  /** días desde la última compra; null = nunca compró */
  last_purchase_days: number | null
  total_count: number
}

export interface Client {
  id: string
  name: string
  city: string | null
  phone: string | null
  cuit: string | null
  credit_limit: number
  opening_balance: number
  opening_date: string
  notes: string | null
  active: boolean
}

export interface ClientInput {
  name: string
  city: string
  phone: string
  cuit: string
  credit_limit: number
  opening_balance: number
  opening_date: string
  notes: string
}

export interface LedgerRow { at: string; kind: string; src_id: string; description: string; debit: number; credit: number }
export interface Aging { d0_15: number; d16_30: number; d31_60: number; d60_plus: number }

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

export async function listClients(q: string, filter: ClientFilter, offset: number, limit = 100): Promise<{ rows: ClientRow[]; total: number }> {
  const rows = unwrap(await supabase.rpc('list_clients', { p_q: q, p_filter: filter, p_limit: limit, p_offset: offset })) as ClientRow[]
  return { rows, total: rows[0]?.total_count ?? 0 }
}

export async function getClient(id: string): Promise<Client> {
  return unwrap(await supabase.from('clients').select('id,name,city,phone,cuit,credit_limit,opening_balance,opening_date,notes,active').eq('id', id).single()) as Client
}

export async function getClientLedger(id: string): Promise<LedgerRow[]> {
  return unwrap(await supabase.from('client_ledger').select('at,kind,src_id,description,debit,credit').eq('client_id', id).order('at')) as LedgerRow[]
}

export async function getClientBalance(id: string): Promise<number> {
  const rows = unwrap(await supabase.from('client_balance').select('balance').eq('client_id', id)) as { balance: number }[]
  return rows[0]?.balance ?? 0
}

export async function getClientAging(id: string): Promise<Aging> {
  const rows = unwrap(await supabase.rpc('client_aging', { p_id: id })) as Aging[]
  return rows[0] ?? { d0_15: 0, d16_30: 0, d31_60: 0, d60_plus: 0 }
}

/** supabase-js omite los `undefined`: acá todo viaja con valor explícito. */
export async function saveClient(id: string | null, d: Partial<ClientInput> & { active?: boolean }): Promise<Client> {
  return unwrap(await supabase.rpc('upsert_client', { p_id: id, p_data: d })) as Client
}

/** Sin historial se borra; con historial se archiva. Si tiene saldo, la base pide `allowBalance`. */
export async function deleteClient(id: string, allowBalance: boolean): Promise<{ result: 'deleted' | 'archived' }> {
  return unwrap(await supabase.rpc('delete_client', { p_id: id, p_allow_balance: allowBalance })) as { result: 'deleted' | 'archived' }
}

export const restoreClient = (id: string) => saveClient(id, { active: true })

export interface StatementDoc {
  id?: string
  number?: string
  at?: string
  balance: number
  previous_balance: number
  buckets: Aging
  rows: { at: string; kind: string; description: string; debit: number; credit: number; balance: number }[]
  client: { id: string; name: string; city: string | null; phone: string | null; cuit: string | null }
}

/** Vista previa: no gasta número. Se numera recién al emitir. */
export async function previewStatement(clientId: string): Promise<StatementDoc> {
  return unwrap(await supabase.rpc('preview_statement', { p_client: clientId })) as StatementDoc
}

export async function createStatement(key: string, clientId: string): Promise<{ id: string; number: string }> {
  return unwrap(await supabase.rpc('create_statement', { p_key: key, p_client: clientId })) as { id: string; number: string }
}

export async function getStatement(id: string): Promise<StatementDoc> {
  return unwrap(await supabase.rpc('get_statement', { p_id: id })) as StatementDoc
}

export interface StatementRow { id: string; number: string; at: string; balance: number }
export async function listClientStatements(clientId: string): Promise<StatementRow[]> {
  return unwrap(await supabase.rpc('client_statements', { p_client: clientId, p_limit: 10 })) as StatementRow[]
}
