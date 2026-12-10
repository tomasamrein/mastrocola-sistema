import { expect, test } from '@playwright/test'
import { api, cleanup, createProduct, EMAIL, fakeEan, login } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

const created: string[] = []
test.afterEach(async () => {
  const sb = await api()
  await cleanup(sb, created.splice(0))
})

test('Ctrl+K abre el buscador y lleva a una sección sin usar el mouse', async ({ page }) => {
  await login(page)
  await page.keyboard.press('Control+k')
  const box = page.getByLabel('Buscar repuestos, secciones y acciones')
  await expect(box).toBeFocused()
  await box.fill('deposito')
  await box.press('Enter')
  await expect(page).toHaveURL(/\/deposito$/)
})

test('"/" abre el buscador y encuentra un repuesto por nombre; Enter abre su ficha', async ({ page }) => {
  const sb = await api()
  const ean = fakeEan()
  const name = `zqx e2e buscador ${ean}`
  created.push(await createProduct(sb, name, ean))
  await sb.auth.signOut()

  await login(page)
  await page.keyboard.press('/')
  const box = page.getByLabel('Buscar repuestos, secciones y acciones')
  await box.fill(name)
  await expect(page.getByRole('option', { name: new RegExp(name) })).toBeVisible()
  await box.press('Enter')
  await expect(page).toHaveURL(/\/stock/)
  await expect(page.getByRole('dialog').getByText(name).first()).toBeVisible()
})
