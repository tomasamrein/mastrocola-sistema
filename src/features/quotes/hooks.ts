import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getQuote, getQuotesSummary, listQuotes, type QuoteFilter } from './api'

export const useQuote = (id: string | null) => useQuery({ queryKey: ['quote', id], queryFn: () => getQuote(id!), enabled: !!id })
export const useQuotes = (q: string, status: QuoteFilter) => useQuery({ queryKey: ['quotes', q, status], queryFn: () => listQuotes(q, status) })
export const useQuotesSummary = () => useQuery({ queryKey: ['quotes-summary'], queryFn: getQuotesSummary })

export function useRefreshQuotes() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['quotes'] })
    void qc.invalidateQueries({ queryKey: ['quote'] })
    void qc.invalidateQueries({ queryKey: ['quotes-summary'] })
  }
}
