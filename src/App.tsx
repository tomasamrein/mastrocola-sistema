import { formatMoney } from '@/lib/money'

export function App() {
  return (
    <main className="mx-auto max-w-xl p-8">
      <h1 className="text-xl font-semibold tracking-tight">Sistema Mastrocola</h1>
      <p className="text-muted mt-2">Base del proyecto lista. Ejemplo de formato: {formatMoney(123456700)}</p>
    </main>
  )
}
