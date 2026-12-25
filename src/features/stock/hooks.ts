import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { countCatalog, getReorderPlan, getBusiness, getShelfOverview, getEquivalents, listCatalog, getMovements, getProduct, getSummary, listDictionary, listShelves, listSuppliers, searchProducts, type StockFilters, listCategories } from './api'

export const useBusiness = () => useQuery({ queryKey: ['business'], queryFn: getBusiness, staleTime: 10 * 60_000 })
export const useShelfOverview = () => useQuery({ queryKey: ['shelf-overview'], queryFn: getShelfOverview })
export const useReorderPlan = () => useQuery({ queryKey: ['reorder-plan'], queryFn: getReorderPlan })
export const useSummary = () => useQuery({ queryKey: ['summary'], queryFn: getSummary })
export const useShelves = () => useQuery({ queryKey: ['shelves'], queryFn: listShelves, staleTime: 5 * 60_000 })
export const useSuppliers = () => useQuery({ queryKey: ['suppliers'], queryFn: listSuppliers, staleTime: 60_000 })
export const useDictionary = () => useQuery({ queryKey: ['dictionary'], queryFn: listDictionary, staleTime: 60_000 })
export const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: listCategories, staleTime: 60_000 })
export const useProduct = (id: string | null) => useQuery({ queryKey: ['product', id], queryFn: () => getProduct(id!), enabled: !!id })
export const useEquivalents = (id: string | null) =>
  useQuery({ queryKey: ['equivalents', id], queryFn: () => getEquivalents(id!), enabled: !!id })
export const useMovements = (id: string | null, enabled: boolean) =>
  useQuery({ queryKey: ['movements', id], queryFn: () => getMovements(id!), enabled: !!id && enabled })

export function useProducts(filters: StockFilters, enabled = true) {
  return useInfiniteQuery({
    queryKey: ['products', filters],
    enabled,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => searchProducts(filters, pageParam),
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.rows.length, 0)
      return loaded < last.total ? loaded : undefined
    },
  })
}

/** Entradas del diccionario para elegir al clasificar. La serie vieja MAS (código propio sin categoría) ya no se ofrece. */
export const selectableEntries = <T extends { prefix: string }>(xs: T[]) => xs.filter((d) => d.prefix !== 'MAS')

export const useCatalogCount = () => useQuery({ queryKey: ['catalog-count'], queryFn: countCatalog, staleTime: 60_000 })

export function useCatalog(q: string, supplierId: string | null, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['catalog', q, supplierId],
    enabled,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => listCatalog(q, supplierId, pageParam),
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
    void qc.invalidateQueries({ queryKey: ['catalog'] })
    void qc.invalidateQueries({ queryKey: ['summary'] })
    void qc.invalidateQueries({ queryKey: ['reorder-plan'] })
    void qc.invalidateQueries({ queryKey: ['shelf-overview'] })
    void qc.invalidateQueries({ queryKey: ['product'] })
    void qc.invalidateQueries({ queryKey: ['movements'] })
    void qc.invalidateQueries({ queryKey: ['equivalents'] })
    void qc.invalidateQueries({ queryKey: ['suppliers'] })
    void qc.invalidateQueries({ queryKey: ['dictionary'] })
    void qc.invalidateQueries({ queryKey: ['categories'] })
    void qc.invalidateQueries({ queryKey: ['metrics'] })
  }
}
