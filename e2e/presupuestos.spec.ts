import { expect, test } from '@playwright/test'
import { api, cleanup, EMAIL, fakeEan, login, stockOf } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

// Ojo: presupuestos y remitos son inmutables. Este test deja 1 presupuesto y 1 remito de prueba en la base de desarrollo.
const products: string[] = []
test.afterEach(async () => { await cleanup(await api(), products.splice(0)) })

test('guardar un presupuesto desde el carrito y convertirlo en venta (una sola vez)', async ({ page }) => {
  const sb = await api()
  const ean = fakeEan()
  const name = `zqx e2e presu ${ean}`
  const { data: p, error } = await sb.rpc('upsert_product', { p_id: null, p_data: { name, ean, min_stock: 1, cost: 600, price: 1000, shelf: null } })
  if (error) throw new Error(error.message)
  const pid = (p as { id: string }).id
  products.push(pid)
  const { error: e2 } = await sb.rpc('adjust_stock', { p_key: crypto.randomUUID(), p_items: [{ product_id: pid, new_qty: 5 }], p_reason: 'e2e' })
  if (e2) throw new Error(e2.message)
  await sb.auth.signOut()

  await login(page)
  await page.goto('/venta')
  const scan = page.getByLabel('Código o nombre del repuesto')
  await scan.fill(ean)
  await scan.press('Enter')
  await expect(page.getByLabel(`Cantidad de ${name}`)).toHaveValue('1')

  await page.getByRole('button', { name: 'Guardar presupuesto' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/Presupuesto .* guardado/)).toBeVisible()
  const number = (await dialog.getByRole('heading').first().innerText()).replace('Presupuesto ', '').trim()
  await dialog.getByRole('button', { name: 'Seguir vendiendo' }).click()
  // el presupuesto no descontó stock
  expect(await stockOf(await api(), pid)).toBe(5)

  // aparece en la lista como abierto
  await page.goto('/presupuestos')
  const row = page.getByRole('row').filter({ has: page.getByText(number, { exact: true }) })
  await expect(row).toContainText('Abierto')
  await row.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Convertir en venta' }).click()

  // vuelve a Nueva venta con el carrito armado y el vínculo al presupuesto
  await expect(page.getByText(`Armado desde el presupuesto ${number}`)).toBeVisible()
  await expect(page.getByLabel(`Cantidad de ${name}`)).toHaveValue('1')
  await page.getByRole('button', { name: 'Confirmar venta' }).click()
  await expect(page.getByRole('dialog').getByText('Venta registrada')).toBeVisible()
  expect(await stockOf(await api(), pid)).toBe(4)
  await page.getByRole('dialog').getByRole('button', { name: 'Nueva venta' }).click()

  // el presupuesto quedó convertido y ya no se puede convertir otra vez
  await page.goto('/presupuestos')
  const row2 = page.getByRole('row').filter({ has: page.getByText(number, { exact: true }) })
  await expect(row2).toContainText('Convertido')
  await row2.click()
  await expect(page.getByRole('dialog').getByText(/Ya se convirtió en la venta/)).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Convertir en venta' })).toHaveCount(0)
})
