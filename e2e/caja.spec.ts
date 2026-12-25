import { expect, test } from '@playwright/test'
import { EMAIL, login } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

// Solo lectura: el cierre es un reporte, no crea datos.
test('cierre de caja: hoy, ayer y desde el buscador', async ({ page }) => {
  await login(page)
  await page.keyboard.press('Control+k')
  const box = page.getByLabel('Buscar repuestos, secciones y acciones')
  await box.fill('cierre de caja')
  await box.press('Enter')
  await expect(page).toHaveURL(/\/caja$/)
  await expect(page.getByText('Efectivo en caja')).toBeVisible()
  await expect(page.getByText('Total cobrado')).toBeVisible()
  await page.getByRole('button', { name: 'Ayer' }).click()
  await expect(page.getByRole('button', { name: 'Ayer' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Total cobrado')).toBeVisible()
})
