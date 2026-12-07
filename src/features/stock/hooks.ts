import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { getEquivalents, getMovements, getProduct, getSummary, listDictionary, listShelves, listSuppliers, searchProducts, type StockFilters } from './api'

export const useSummary = () => useQuery({ queryKey: ['summary'], queryFn: getSummary })
export const useShelves = () => useQuery({ queryKey: ['shelves'], queryFn: listShelves, staleTime: 5 * 60_000 })
export const useSuppliers = () => useQuery({ queryKey: ['suppliers'], queryFn: listSuppliers, staleTime: 60_000 })
export const useDictionary = () => useQuery({ queryKey: ['dictionary'], queryFn: listDictionary, staleTime: 60_000 })
export const useProduct = (id: string | null) => useQuery({ queryKey: ['product', id], queryFn: () => getProduct(id!), enabled: !!id })
export const useEquivalents = (id: string | null) =>
  useQuery({ queryKey: ['equivalents', id], queryFn: () => getEquivalents(id!), enabled: !!id })
export const useMovements = (id: string | null, enabled: boolean) =>
  useQuery({ queryKey: ['movements', id], queryFn: () => getMovements(id!), enabled: !!id && enabled })

export function useProducts(filters: StockFilters) {
  return useInfiniteQuery({
    queryKey: ['products', filters],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => searchProducts(filters, pageParam),
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.rows.length, 0)
      return loaded < last.total ? loaded : undefined
    },
  })
}

/** Después de cambiar productos o stock: refresca listas, resumen y fichas abiertas. */
export function useRefreshStock() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['products'] })
    void qc.invalidateQueries({ queryKey: ['summary'] })
    void qc.invalidateQueries({ queryKey: ['product'] })
    void qc.invalidateQueries({ queryKey: ['movements'] })
    void qc.invalidateQueries({ queryKey: ['equivalents'] })
    void qc.invalidateQueries({ queryKey: ['suppliers'] })
    void qc.invalidateQueries({ queryKey: ['dictionary'] })
  }
}
