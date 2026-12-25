import { expect, test } from '@playwright/test'
import { api, EMAIL, login } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

// Solo lectura: usa el documento más reciente que ya exista (no crea datos).
test('documentos: lista, filtro por tipo, búsqueda por número y abrir el documento', async ({ page }) => {
  const sb = await api()
  const { data, error } = await sb.rpc('list_documents', { p_q: '', p_kind: 'remito', p_limit: 1, p_offset: 0 })
  if (error) throw new Error(error.message)
  const first = (data as { rows: { number: string }[] }).rows[0]
  await sb.auth.signOut()
  test.skip(!first, 'Todavía no hay remitos en la base')
  if (!first) return

  await login(page)
  await page.goto('/documentos')
  await page.getByRole('button', { name: /^Remitos/ }).click()
  await page.getByLabel('Buscar documento').fill(first.number)
  const row = page.getByRole('row').filter({ has: page.getByText(first.number, { exact: true }) })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Remito')
  await row.click()
  await expect(page.getByRole('dialog')).toContainText(first.number)
})
