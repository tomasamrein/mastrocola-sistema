import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { getClient, getClientAging, getClientBalance, getClientLedger, getStatement, listClientStatements, listClients, previewStatement, type ClientFilter } from './api'

export function useClients(q: string, filter: ClientFilter) {
  return useInfiniteQuery({
    queryKey: ['clients', q, filter],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => listClients(q, filter, pageParam),
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.rows.length, 0)
      return loaded < last.total ? loaded : undefined
    },
  })
}
export const useClient = (id: string | null) => useQuery({ queryKey: ['client', id], queryFn: () => getClient(id!), enabled: !!id })
export const useClientLedger = (id: string | null) => useQuery({ queryKey: ['client-ledger', id], queryFn: () => getClientLedger(id!), enabled: !!id })
export const useClientBalance = (id: string | null) => useQuery({ queryKey: ['client-balance', id], queryFn: () => getClientBalance(id!), enabled: !!id })
export const useClientAging = (id: string | null) => useQuery({ queryKey: ['client-aging', id], queryFn: () => getClientAging(id!), enabled: !!id })

export function useRefreshClients() {
  const qc = useQueryClient()
  return () => {
    for (const k of ['clients', 'client', 'client-statements', 'client-ledger', 'client-aging', 'client-balance', 'client-sales', 'client-products']) void qc.invalidateQueries({ queryKey: [k] })
  }
}

export const useStatementPreview = (id: string | null) => useQuery({ queryKey: ['statement-preview', id], queryFn: () => previewStatement(id!), enabled: !!id, gcTime: 0 })
export const useStatement = (id: string | null) => useQuery({ queryKey: ['statement', id], queryFn: () => getStatement(id!), enabled: !!id, staleTime: Infinity })
export const useClientStatements = (id: string | null) => useQuery({ queryKey: ['client-statements', id], queryFn: () => listClientStatements(id!), enabled: !!id })
