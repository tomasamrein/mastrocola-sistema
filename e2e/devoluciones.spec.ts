import { expect, test } from '@playwright/test'
import { api, cleanup, EMAIL, fakeEan, login, stockOf } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

// Ojo: remitos, pagos, devoluciones y anulaciones son inmutables. Este test deja esos documentos de prueba en la base de desarrollo.
const products: string[] = []
const clients: string[] = []
test.afterEach(async () => {
  const sb = await api()
  for (const id of clients.splice(0)) await sb.rpc('upsert_client', { p_id: id, p_data: { active: false } })
  await cleanup(sb, products.splice(0))
})

async function balanceOf(clientId: string): Promise<number> {
  const sb = await api()
  const { data } = await sb.from('client_balance').select('balance').eq('client_id', clientId).single()
  return (data as { balance: number }).balance
}

test('devolver parte de un remito y anular un pago: stock, cuenta corriente y documentos', async ({ page }) => {
  const sb = await api()
  const ean = fakeEan()
  const name = `zqx e2e devo ${ean}`
  const { data: p, error } = await sb.rpc('upsert_product', { p_id: null, p_data: { name, ean, min_stock: 1, cost: 600, price: 1000, shelf: null } })
  if (error) throw new Error(error.message)
  const pid = (p as { id: string }).id
  products.push(pid)
  await sb.rpc('adjust_stock', { p_key: crypto.randomUUID(), p_items: [{ product_id: pid, new_qty: 5 }], p_reason: 'e2e' })
  const cname = `zqx e2e cliente devo ${ean}`
  const { data: c } = await sb.rpc('upsert_client', { p_id: null, p_data: { name: cname, credit_limit: 0 } })
  const cid = (c as { id: string }).id
  clients.push(cid)
  const { error: es } = await sb.rpc('create_sale', { p_key: crypto.randomUUID(), p_client: cid, p_payment_type: 'cuenta', p_method: null, p_discount: 0, p_items: [{ product_id: pid, qty: 2 }], p_allow_over_limit: false, p_quote_id: null })
  if (es) throw new Error(es.message)
  const { error: ep } = await sb.rpc('register_payment', { p_key: crypto.randomUUID(), p_client: cid, p_amount: 500, p_method: 'efectivo', p_note: null })
  if (ep) throw new Error(ep.message)
  expect(await stockOf(sb, pid)).toBe(3)
  expect(await balanceOf(cid)).toBe(1500)
  await sb.auth.signOut()

  await login(page)
  await page.goto(`/clientes?id=${cid}`)

  // devolver 1 de las 2 unidades desde el remito
  await page.getByRole('tab', { name: 'Compras' }).click()
  await page.getByRole('button', { name: /Remito/ }).first().click()
  await page.getByRole('button', { name: 'Devolver repuestos' }).click()
  await page.getByLabel(`Devolver uno más de ${name}`).click()
  await page.getByRole('button', { name: 'Registrar devolución' }).click()
  await expect(page.getByText(/Devolución .* registrada/)).toBeVisible()
  await expect(page.getByText('ACREDITADO EN CUENTA CORRIENTE')).toBeVisible()
  expect(await stockOf(await api(), pid)).toBe(4)
  expect(await balanceOf(cid)).toBe(500)

  // no se puede devolver más de lo que queda (la segunda unidad sí; después ya no)
  await page.keyboard.press('Escape')   // cierra la devolución; queda abierto el remito
  await page.getByRole('button', { name: 'Devolver repuestos' }).click()
  await expect(page.getByLabel(`Unidades a devolver de ${name}`)).toHaveAttribute('max', '1')
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByRole('dialog', { name: /Devolver/ })).toBeHidden()   // esperar a que termine de cerrarse antes del Escape

  // anular el pago: la deuda vuelve
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Cuenta corriente' }).click()
  await page.getByRole('row').filter({ hasText: 'Pago · recibo' }).click()
  await page.getByRole('button', { name: 'Anular pago…' }).click()
  await page.getByLabel('Motivo de la anulación').fill('Se cargó dos veces')
  await page.getByRole('button', { name: 'Anular pago' }).click()
  await expect(page.getByRole('row').filter({ hasText: 'Pago anulado' })).toBeVisible()
  expect(await balanceOf(cid)).toBe(1000)
})
