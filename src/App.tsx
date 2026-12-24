import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { AppLayout } from '@/app/AppLayout'
import { AuthProvider, useAuth } from '@/features/auth/AuthProvider'
import { LoginPage } from '@/features/auth/LoginPage'
import { HomePage } from '@/features/home/HomePage'
import { CashPage } from '@/features/cash/CashPage'
import { ClientsPage } from '@/features/clients/ClientsPage'
import { DepositoPage } from '@/features/deposito/DepositoPage'
import { DocumentsPage } from '@/features/documents/DocumentsPage'
import { PlaceholderPage } from '@/features/home/PlaceholderPage'
import { QuotesPage } from './features/quotes/QuotesPage'
import { SalePage } from '@/features/sales/SalePage'
import { LinkBarcodesPage } from '@/features/stock/LinkBarcodesPage'
import { ReorderPage } from '@/features/stock/ReorderPage'
import { CountPage, ReceivePage } from '@/features/stock/ScanPage'
import { StockPage } from '@/features/stock/StockPage'
import { PrintProvider } from '@/ui/Print'
import { ThemeProvider } from '@/ui/Theme'
import { ToastProvider } from '@/ui/Toast'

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
        <Route path="metricas" element={<PlaceholderPage icon="metricas" title="Métricas" stage="Etapa 3" text="Cuánto vendés, cuánto ganás y qué se mueve." />} />
        <Route path="ajustes" element={<PlaceholderPage icon="ajustes" title="Ajustes" stage="Etapa 3" text="Datos del negocio, reglas de alertas y copias de seguridad." />} />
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
