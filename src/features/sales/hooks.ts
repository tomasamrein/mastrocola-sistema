import { useQuery } from '@tanstack/react-query'
import { getSale, listClientProducts, listClientSales } from './api'

export const useClientSales = (id: string | null) => useQuery({ queryKey: ['client-sales', id], queryFn: () => listClientSales(id!), enabled: !!id })
export const useClientProducts = (id: string | null, enabled = true) => useQuery({ queryKey: ['client-products', id], queryFn: () => listClientProducts(id!), enabled: !!id && enabled })
export const useSale = (id: string | null) => useQuery({ queryKey: ['sale', id], queryFn: () => getSale(id!), enabled: !!id, staleTime: Infinity })
