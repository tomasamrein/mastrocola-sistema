import { expect, test } from '@playwright/test'
import { EMAIL, login } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

// Solo lectura.
test('métricas: períodos, ranking y tarjetas', async ({ page }) => {
  await login(page)
  await page.goto('/metricas')
  await expect(page.getByText('Ticket promedio')).toBeVisible()
  await expect(page.getByText('Comparado con los 7 días anteriores')).toBeVisible()
  await page.getByRole('button', { name: 'Hoy' }).click()
  await expect(page.getByText('Comparado con ayer')).toBeVisible()
  await page.getByRole('button', { name: '30 días' }).click()
  await expect(page.getByText('Comparado con los 30 días anteriores')).toBeVisible()
  await page.getByRole('button', { name: 'Ganancia', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Ganancia', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: /Plata en la calle/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Stock parado/ })).toBeVisible()
})
