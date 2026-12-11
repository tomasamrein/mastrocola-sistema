import { expect, test } from '@playwright/test'
import { api, EMAIL, login } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

interface Item { i: string; x: number; y: number; w: number; h: number }
async function saved(): Promise<Item[] | null> {
  const sb = await api()
  const { data } = await sb.from('dashboard_layouts').select('layout').maybeSingle()
  await sb.auth.signOut()
  return data ? (data.layout as { items: Item[] }).items : null
}
async function wipe() {
  const sb = await api()
  const { data: u } = await sb.auth.getUser()
  if (u.user) await sb.from('dashboard_layouts').delete().eq('user_id', u.user.id)
  await sb.auth.signOut()
}

test.beforeEach(wipe)
test.afterEach(wipe)

test('personalizar el inicio: mover, quitar y agregar módulos queda guardado y se puede restablecer', async ({ page }) => {
  await login(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Ventas por día' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Actividad reciente' })).toBeVisible()

  // sin modo edición no hay manijas ni se mueve nada
  await expect(page.getByRole('button', { name: /^Quitar / })).toHaveCount(0)

  await page.getByRole('button', { name: 'Personalizar inicio' }).click()

  // mover "Ventas por día" hacia abajo, arrastrándolo
  const chart = page.locator('.wg', { hasText: 'Ventas por día' })
  const before = await chart.boundingBox()
  expect(before).not.toBeNull()
  await page.mouse.move(before!.x + before!.width / 2, before!.y + 30)
  await page.mouse.down()
  await page.mouse.move(before!.x + before!.width / 2, before!.y + 160, { steps: 8 })
  await page.mouse.move(before!.x + before!.width / 2, before!.y + 420, { steps: 12 })
  await page.mouse.up()

  // quitar "Actividad reciente"
  await page.getByRole('button', { name: 'Quitar Actividad reciente' }).click()
  await expect(page.getByRole('heading', { name: 'Actividad reciente' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Listo' }).click()

  await expect.poll(async () => (await saved())?.some((i) => i.i === 'actividad'), { timeout: 8000 }).toBe(false)
  const items = (await saved())!
  expect(items.find((i) => i.i === 'ventas_dia')!.y).toBeGreaterThan(0)

  // recarga: sigue igual
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Ventas por día' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Actividad reciente' })).toHaveCount(0)

  // agregarlo de nuevo
  await page.getByRole('button', { name: 'Personalizar inicio' }).click()
  await page.getByRole('button', { name: 'Agregar módulo' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Agregar Actividad reciente' }).click()
  await expect(page.getByRole('heading', { name: 'Actividad reciente' })).toBeVisible()
  await page.getByRole('button', { name: 'Listo' }).click()
  await expect.poll(async () => (await saved())?.some((i) => i.i === 'actividad'), { timeout: 8000 }).toBe(true)

  // restablecer: vuelve a la fábrica y se borra lo guardado
  await page.getByRole('button', { name: 'Personalizar inicio' }).click()
  page.once('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Restablecer' }).click()
  await expect.poll(saved, { timeout: 8000 }).toBeNull()
  await page.getByRole('button', { name: 'Listo' }).click()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Actividad reciente' })).toBeVisible()
})
