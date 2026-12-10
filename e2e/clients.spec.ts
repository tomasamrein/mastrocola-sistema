import { expect, test } from '@playwright/test'
import { api, EMAIL, fakeEan, login } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

// Los clientes no se borran: los de prueba se archivan al terminar.
const created: string[] = []
test.afterEach(async () => {
  const sb = await api()
  for (const id of created.splice(0)) await sb.rpc('upsert_client', { p_id: id, p_data: { active: false } })
  await sb.auth.signOut()
})

test('un cliente con saldo inicial aparece en la lista y muestra su cuenta corriente', async ({ page }) => {
  const sb = await api()
  const name = `zqx e2e cliente ${fakeEan()}`
  const { data, error } = await sb.rpc('upsert_client', { p_id: null, p_data: { name, city: 'Santa Fe', credit_limit: 50000, opening_balance: 120000 } })
  if (error) throw new Error(error.message)
  created.push((data as { id: string }).id)
  await sb.auth.signOut()

  await login(page)
  await page.goto('/clientes')
  await page.getByLabel('Buscar cliente').fill(name)
  await page.getByText(name).first().click()
  await expect(page.getByRole('heading', { name: new RegExp(name) })).toBeVisible()
  await expect(page.getByText('Pasó el límite').first()).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Saldo inicial' })).toBeVisible()
})

test('se puede crear un cliente desde la pantalla', async ({ page }) => {
  const name = `zqx e2e alta ${fakeEan()}`
  await login(page)
  await page.goto('/clientes')
  await page.getByRole('button', { name: /Nuevo/ }).click()
  await page.getByLabel('Nombre').fill(name)
  await page.getByLabel('Localidad').fill('Rafaela')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByRole('heading', { name: new RegExp(name) })).toBeVisible()

  const sb = await api()
  const { data } = await sb.from('clients').select('id').eq('name', name).single()
  created.push((data as { id: string }).id)
  await sb.auth.signOut()
})
