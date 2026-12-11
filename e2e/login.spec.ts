import { expect, test } from '@playwright/test'
import { EMAIL, login } from './helpers'

test.skip(!EMAIL, 'Falta E2E_EMAIL / E2E_PASSWORD en .env.local')

test('entra con el usuario de prueba y ve el Inicio', async ({ page }) => {
  await login(page)
  await expect(page.locator('.lead')).toContainText('esto es lo que está pasando en el negocio')
})

test('con una contraseña incorrecta no entra y avisa', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Contraseña').fill('incorrecta-123')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
})
