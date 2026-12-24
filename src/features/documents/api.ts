import type { DocFilter, DocKind } from '@/domain/documents'
import { supabase } from '@/lib/supabase'

export interface DocRow {
  kind: DocKind
  id: string
  number: string
  at: string
  client_id: string | null
  client_name: string | null
  total: number
  status: string
  method: string | null
}

export interface DocList { rows: DocRow[]; total: number; counts: Record<DocFilter, number> }

export async function listDocuments(q: string, kind: DocFilter, limit: number): Promise<DocList> {
  const { data, error } = await supabase.rpc('list_documents', { p_q: q, p_kind: kind, p_limit: limit, p_offset: 0 })
  if (error) throw new Error(error.message)
  return data as DocList
}
