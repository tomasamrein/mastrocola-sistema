import { expect, test } from '@playwright/test'
import { api, cleanup, createProduct, EMAIL, fakeEan, login } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

const created: string[] = []
test.afterEach(async () => {
  const sb = await api()
  await cleanup(sb, created.splice(0))
})

test('la campana lista un producto contado en cero como sin stock', async ({ page }) => {
  const sb = await api()
  const ean = fakeEan()
  const name = `zqx e2e alerta ${ean}`
  const id = await createProduct(sb, name, ean)
  created.push(id)
  await sb.rpc('adjust_stock', { p_key: crypto.randomUUID(), p_items: [{ product_id: id, new_qty: 0 }], p_reason: 'e2e' })
  await sb.auth.signOut()

  await login(page)
  await page.getByRole('button', { name: /Pendientes/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Para reponer')).toBeVisible()
  await expect(dialog.getByText(name)).toBeVisible()
  await dialog.getByText(name).click()
  await expect(page).toHaveURL(/\/stock/)
})

test('Depósito muestra el mapa y permite elegir una estantería', async ({ page }) => {
  await login(page)
  await page.goto('/deposito')
  const slots = page.locator('.slot')
  await expect(slots.first()).toBeVisible()
  await slots.first().click()
  await expect(page.getByRole('heading', { name: /^Estantería / })).toBeVisible()
  await expect(page.getByRole('button', { name: /Etiqueta del estante/ })).toBeVisible()
})
