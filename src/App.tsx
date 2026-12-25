import { lazy, type ComponentType } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { AppLayout } from '@/app/AppLayout'
import { AuthProvider, useAuth } from '@/features/auth/AuthProvider'
import { LoginPage } from '@/features/auth/LoginPage'
import { PrintProvider } from '@/ui/Print'
import { ThemeProvider } from '@/ui/Theme'
import { ToastProvider } from '@/ui/Toast'

// Cada pantalla se descarga recién cuando se abre (la primera carga en el celular del depósito queda liviana).
const page = <T extends Record<string, unknown>>(load: () => Promise<T>, name: keyof T) =>
  lazy(() => load().then((m) => ({ default: m[name] as ComponentType })))
const HomePage = page(() => import('@/features/home/HomePage'), 'HomePage')
const CashPage = page(() => import('@/features/cash/CashPage'), 'CashPage')
const ClientsPage = page(() => import('@/features/clients/ClientsPage'), 'ClientsPage')
const DepositoPage = page(() => import('@/features/deposito/DepositoPage'), 'DepositoPage')
const DocumentsPage = page(() => import('@/features/documents/DocumentsPage'), 'DocumentsPage')
const MetricsPage = page(() => import('@/features/metrics/MetricsPage'), 'MetricsPage')
const QuotesPage = page(() => import('@/features/quotes/QuotesPage'), 'QuotesPage')
const SalePage = page(() => import('@/features/sales/SalePage'), 'SalePage')
const SettingsPage = page(() => import('@/features/settings/SettingsPage'), 'SettingsPage')
const LinkBarcodesPage = page(() => import('@/features/stock/LinkBarcodesPage'), 'LinkBarcodesPage')
const ReorderPage = page(() => import('@/features/stock/ReorderPage'), 'ReorderPage')
const CountPage = page(() => import('@/features/stock/ScanPage'), 'CountPage')
const ReceivePage = page(() => import('@/features/stock/ScanPage'), 'ReceivePage')
const StockPage = page(() => import('@/features/stock/StockPage'), 'StockPage')

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: true } } })

function Gate() {
  const { session, ready } = useAuth()
  if (!ready) return <div className="login"><p className="muted">Cargando…</p></div>
  if (!session) return <LoginPage />
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<HomePage />} />
        <Route path="stock" element={<StockPage />} />
        <Route path="stock/conteo" element={<CountPage />} />
        <Route path="stock/ingreso" element={<ReceivePage />} />
        <Route path="stock/pedido" element={<ReorderPage />} />
        <Route path="stock/codigos" element={<LinkBarcodesPage />} />
        <Route path="venta" element={<SalePage />} />
        <Route path="deposito" element={<DepositoPage />} />
        <Route path="clientes" element={<ClientsPage />} />
        <Route path="presupuestos" element={<QuotesPage />} />
        <Route path="documentos" element={<DocumentsPage />} />
        <Route path="caja" element={<CashPage />} />
        <Route path="metricas" element={<MetricsPage />} />
        <Route path="ajustes" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <PrintProvider>
            <AuthProvider>
              <BrowserRouter>
                <Gate />
              </BrowserRouter>
            </AuthProvider>
          </PrintProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}
