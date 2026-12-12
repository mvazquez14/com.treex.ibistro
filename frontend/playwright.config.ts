import { defineConfig, devices } from '@playwright/test'
import 'dotenv/config'

// Origin only — absolute paths like /ibistro are appended. Avoid trailing /ibistro here
// so goto('/') never becomes ambiguous with SPA product landings.
const baseURL = process.env.E2E_ORIGIN || 'https://test.treex.com.mx'

/**
 * UAT E2E suite for iBistro (Nuna signup → Stripe → onboarding → catalogs → /c/{slug}).
 * Legacy FastAPI email/password specs under ./tests are unused by this config.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 1,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
  ],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
})
