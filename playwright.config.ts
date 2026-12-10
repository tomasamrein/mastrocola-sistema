import { defineConfig, devices } from '@playwright/test'

// Las credenciales de prueba (E2E_EMAIL / E2E_PASSWORD) y la conexión a Supabase salen de .env.local.
try { process.loadEnvFile('.env.local') } catch { /* en CI vienen del entorno */ }

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5199', locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: { command: 'npm run dev -- --port 5199 --strictPort --bypass-lock', url: 'http://localhost:5199', reuseExistingServer: false, timeout: 60_000 },
})
