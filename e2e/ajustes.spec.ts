import { expect, test } from '@playwright/test'
import { EMAIL, login } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

// No guarda nada: los datos del negocio son los reales del proyecto de desarrollo.
test('ajustes: datos del negocio, validación del CUIT, historial y tema', async ({ page }) => {
  await login(page)
  await page.goto('/ajustes')
  await expect(page.getByLabel('Nombre comercial')).not.toHaveValue('')
  const cuit = page.getByLabel('CUIT')
  const before = await cuit.inputValue()
  await cuit.fill('123')
  await page.getByRole('button', { name: 'Guardar datos' }).click()
  await expect(page.getByText('El CUIT no es válido')).toBeVisible()
  await cuit.fill(before)

  await page.getByRole('button', { name: 'Precios', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Historial de cambios/ })).toBeVisible()

  await page.getByRole('button', { name: 'Oscuro' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'Claro' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})
