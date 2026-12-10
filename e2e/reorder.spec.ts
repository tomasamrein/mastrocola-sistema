import { expect, test } from '@playwright/test'
import { api, cleanup, createProduct, EMAIL, fakeEan, login } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

const created: string[] = []
test.afterEach(async () => {
  const sb = await api()
  await cleanup(sb, created.splice(0))
})

test('el pedido sugerido incluye un producto sin stock con la cantidad calculada', async ({ page }) => {
  const sb = await api()
  const ean = fakeEan()
  const name = `zqx e2e pedido ${ean}`
  const id = await createProduct(sb, name, ean) // mínimo 1 → pide max(1×2−0, 1) = 2
  created.push(id)
  await sb.rpc('adjust_stock', { p_key: crypto.randomUUID(), p_items: [{ product_id: id, new_qty: 0 }], p_reason: 'e2e' })
  await sb.auth.signOut()

  await login(page)
  await page.goto('/stock/pedido')
  await expect(page.getByLabel(`Cantidad a pedir de ${name}`)).toHaveValue('2')
  await expect(page.getByRole('button', { name: /Copiar pedido/ }).first()).toBeVisible()
})
