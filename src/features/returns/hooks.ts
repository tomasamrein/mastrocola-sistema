import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getReturn } from './api'

export const useReturn = (id: string | null) => useQuery({ queryKey: ['return', id], queryFn: () => getReturn(id!), enabled: !!id, staleTime: Infinity })

/** Después de devolver o anular: refresca remitos, cuentas y los números del Inicio. */
export function useRefreshReturns() {
  const qc = useQueryClient()
  return () => {
    for (const k of ['sale', 'client-sales', 'client-products', 'dashboard-money', 'dashboard-series', 'payment']) void qc.invalidateQueries({ queryKey: [k] })
  }
}
