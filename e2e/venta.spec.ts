import { expect, test } from '@playwright/test'
import { api, cleanup, EMAIL, fakeEan, login } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

// Ojo: las ventas y los pagos son inmutables (no se pueden borrar). Este test deja remitos de prueba en la base de desarrollo;
// los productos y el cliente se archivan al terminar.
const products: string[] = []
const clients: string[] = []
test.afterEach(async () => {
  const sb = await api()
  for (const id of clients.splice(0)) await sb.rpc('upsert_client', { p_id: id, p_data: { active: false } })
  await cleanup(sb, products.splice(0))
})

test('vender a cuenta corriente con el lector y cobrar después: stock, saldo y recibo', async ({ page }) => {
  const sb = await api()
  const ean = fakeEan()
  const name = `zqx e2e venta ${ean}`
  const { data: p, error } = await sb.rpc('upsert_product', { p_id: null, p_data: { name, ean, min_stock: 1, cost: 600, price: 1000, shelf: null } })
  if (error) throw new Error(error.message)
  const pid = (p as { id: string }).id
  products.push(pid)
  const { error: e2 } = await sb.rpc('adjust_stock', { p_key: crypto.randomUUID(), p_items: [{ product_id: pid, new_qty: 5 }], p_reason: 'e2e' })
  if (e2) throw new Error(e2.message)
  const cname = `zqx e2e taller ${ean}`
  const { data: c } = await sb.rpc('upsert_client', { p_id: null, p_data: { name: cname, credit_limit: 10000 } })
  clients.push((c as { id: string }).id)
  await sb.auth.signOut()

  await login(page)
  await page.goto('/venta')
  const scan = page.getByLabel('Código o nombre del repuesto')
  await scan.fill(ean)
  await scan.press('Enter')
  await scan.fill(ean)
  await scan.press('Enter')   // dos lecturas = 2 unidades
  await expect(page.getByLabel(`Cantidad de ${name}`)).toHaveValue('2')

  await page.getByRole('button', { name: /Mostrador/ }).click()
  await page.getByLabel('Buscar cliente').fill(cname)
  await page.getByText(cname).first().click()
  await expect(page.getByRole('button', { name: 'Cuenta corriente' })).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Confirmar venta' }).click()
  await expect(page.getByText('Venta registrada')).toBeVisible()
  await expect(page.getByText(/sumado a la cuenta corriente/)).toBeVisible()
  await page.getByRole('button', { name: 'Nueva venta' }).click()

  // El taller ahora debe $ 2.000 y ve la compra
  await page.goto('/clientes')
  await page.getByLabel('Buscar cliente').fill(cname)
  await page.getByText(cname).first().click()
  await expect(page.getByRole('cell', { name: /Remito 0001-/ })).toBeVisible()
  await page.getByRole('tab', { name: 'Compras' }).click()
  await expect(page.getByText(/2× zqx e2e venta/)).toBeVisible()

  // Pago parcial por transferencia
  await page.getByRole('button', { name: 'Registrar pago' }).click()
  await page.getByLabel('¿Cuánto paga?').fill('500')
  await page.getByRole('button', { name: 'Transferencia' }).click()
  await page.getByRole('button', { name: 'Registrar pago' }).last().click()
  await expect(page.getByText(/Pago registrado · recibo 0001-/)).toBeVisible()
  await page.getByRole('tab', { name: 'Cuenta corriente' }).click()
  await expect(page.getByRole('cell', { name: /Pago · recibo/ })).toBeVisible()

  const sb2 = await api()
  const { data: after } = await sb2.from('products').select('stock').eq('id', pid).single()
  expect((after as { stock: number }).stock).toBe(3)
  await sb2.auth.signOut()
})
