import { expect, test, type Page } from '@playwright/test'
import { api, cleanup, createProduct, EMAIL, fakeEan, login, stockOf } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

// Lo que crea cada test se limpia siempre, aunque el test falle o venza el tiempo.
const created: string[] = []
test.afterEach(async () => {
  const sb = await api()
  await cleanup(sb, created.splice(0))
})

/** El lector de código de barras se comporta como un teclado: tipea el código y manda Enter. */
async function scan(page: Page, code: string) {
  const field = page.getByLabel('Código a escanear')
  await field.fill(code)
  await field.press('Enter')
}

test('contar por escaneo: cada lectura suma 1 y al guardar queda el stock', async ({ page }) => {
  const sb = await api()
  const ean = fakeEan()
  const name = `zqx e2e conteo ${ean}`
  const id = await createProduct(sb, name, ean)
  created.push(id)
  try {
    await login(page)
    await page.goto('/stock/conteo')
    await expect(page.getByLabel('Código a escanear')).toBeFocused()
    await scan(page, ean)
    await scan(page, ean)
    await scan(page, ean)
    await expect(page.getByLabel(`Cantidad de ${name}`)).toHaveValue('3')
    await page.getByRole('button', { name: /Guardar conteo/ }).click()
    await expect.poll(() => stockOf(sb, id)).toBe(3)
  } finally {
    await sb.auth.signOut()
  }
})

test('ingreso masivo: suma al stock existente', async ({ page }) => {
  const sb = await api()
  const ean = fakeEan()
  const name = `zqx e2e ingreso ${ean}`
  const id = await createProduct(sb, name, ean)
  created.push(id)
  try {
    await sb.rpc('adjust_stock', { p_key: crypto.randomUUID(), p_items: [{ product_id: id, new_qty: 4 }], p_reason: 'e2e' })
    await login(page)
    await page.goto('/stock/ingreso')
    await scan(page, ean)
    await scan(page, ean)
    await page.getByRole('button', { name: /Confirmar ingreso/ }).click()
    await expect.poll(() => stockOf(sb, id)).toBe(6)
  } finally {
    await sb.auth.signOut()
  }
})
