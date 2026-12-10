import { expect, test, type Page } from '@playwright/test'

import {
  fillCateringCatalog,
  fillEventGiroCatalog,
  fillRestaurantCatalog,
} from './helpers/catalog'
import { ensurePngFixtures } from './helpers/fixtures'
import { completeOnboarding } from './helpers/onboarding'
import {
  advanceRestaurantOrder,
  assertQuoteInDashboard,
  submitPublicQuote,
  submitRestaurantOrder,
} from './helpers/public'
import { signupAndPayWithStripe } from './helpers/signup'
import { loadRunState, saveGiroState } from './helpers/state'

const RUN_TS = process.env.E2E_RUN_TS || String(Date.now()).slice(-8)

const GIROS = [
  'catering',
  'restaurant',
  'event_venue',
  'decoration',
  'furniture_rental',
  'audio_lighting',
  'floral_design',
  'bar_mixology',
  'photo_video',
] as const

type Giro = (typeof GIROS)[number]

function phoneFor(index: number): string {
  // E.164 MX mobile (+52 + 10 digits). Keep a non-zero national leading digit so
  // clean_phone / uniqueness checks don't reject padded RUN_TS values.
  const seed = `${RUN_TS}${index}`.replace(/\D/g, '')
  const last8 = seed.padStart(8, '1').slice(-8)
  return `+5233${last8}`
}

function emailFor(giro: Giro): string {
  // Always subaddress — Stripe checkout email must be unused for the create-account path.
  // Catering keeps the mavp90+…@hotmail.com mailbox (same inbox as mavp90@hotmail.com).
  if (giro === 'catering') return `mavp90+e2e-catering-${RUN_TS}@hotmail.com`
  return `mavp90+e2e-${giro}-${RUN_TS}@hotmail.com`
}

function slugFor(giro: Giro): string {
  return `e2e-${giro}-${RUN_TS}`.toLowerCase().replace(/_/g, '-')
}

function businessNameFor(giro: Giro): string {
  // Slug is derived from business name — use the target slug as the name.
  return slugFor(giro)
}

function rfcFor(giro: Giro, index: number): string {
  // 12–13 char RFC-like unique values for UAT uniqueness constraints
  const suffix = `${index}${RUN_TS}`.replace(/\D/g, '').slice(0, 6).padEnd(6, '0')
  return `E2E${giro.slice(0, 3).toUpperCase()}${suffix}`.slice(0, 13)
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(() => {
  ensurePngFixtures()
})

test.describe('Block A — signup → onboarding → catalogs', () => {
  for (const [index, giro] of GIROS.entries()) {
    test(`giro ${giro}`, async ({ page }) => {
      test.setTimeout(300_000)
      const email = emailFor(giro)
      const phone = phoneFor(index)
      const slug = slugFor(giro)
      const businessName = businessNameFor(giro)

      await signupAndPayWithStripe(page, {
        email,
        phone,
        businessName,
        firstName: 'Mario',
        lastName: giro.slice(0, 8),
      })

      await completeOnboarding(page, {
        giro,
        businessName,
        slugHint: slug,
        whatsapp: phone,
        rfc: rfcFor(giro, index),
      })

      // Prefer reading the live slug from the UI / public URL if auto-slug differs.
      const resolvedSlug = await resolveSlug(page, slug, businessName)

      if (giro === 'catering') {
        await fillCateringCatalog(page)
      } else if (giro === 'restaurant') {
        await fillRestaurantCatalog(page)
      } else {
        await fillEventGiroCatalog(page, giro)
      }

      saveGiroState({
        giro,
        slug: resolvedSlug,
        email,
        phone,
        businessName,
      })
    })
  }
})

test.describe('Block B — public /c/{slug}', () => {
  test('catering + event_venue quotes', async ({ browser, page }) => {
    test.setTimeout(180_000)
    const state = loadRunState()
    const catering = state.giros.catering
    const venue = state.giros.event_venue
    expect(catering?.slug, 'catering slug from Block A').toBeTruthy()
    expect(venue?.slug, 'event_venue slug from Block A').toBeTruthy()

    // Provider session is the last Block A page (photo_video). Re-login catering via storage is hard;
    // use dashboard cookies from a fresh login is out of scope — reopen dashboard with catering
    // by signing in is complex. Instead: public quote with clean context, then use API/login page.
    // Practical approach: navigate public first, then login to catering dashboard with email/password.

    const { token: cateringToken } = await submitPublicQuote(browser, catering.slug)
    expect(cateringToken).toBeTruthy()

    {
      const ctx = await browser.newContext()
      const provider = await ctx.newPage()
      await loginProvider(provider, catering.email)
      await assertQuoteInDashboard(provider, '+523316707978')
      await ctx.close()
    }

    const { token: venueToken } = await submitPublicQuote(browser, venue.slug)
    expect(venueToken).toBeTruthy()

    {
      const ctx = await browser.newContext()
      const provider = await ctx.newPage()
      await loginProvider(provider, venue.email)
      await assertQuoteInDashboard(provider, '+523316707978')
      await ctx.close()
    }
  })

  test('restaurant order flow', async ({ browser }) => {
    test.setTimeout(180_000)
    const state = loadRunState()
    const restaurant = state.giros.restaurant
    expect(restaurant?.slug, 'restaurant slug from Block A').toBeTruthy()

    const orderToken = await submitRestaurantOrder(browser, restaurant.slug)
    expect(orderToken).toBeTruthy()

    const ctx = await browser.newContext()
    const provider = await ctx.newPage()
    await loginProvider(provider, restaurant.email)
    await advanceRestaurantOrder(provider)
    await ctx.close()
  })
})

async function resolveSlug(page: Page, preferred: string, businessName: string): Promise<string> {
  // Try settings / profile micro-landing link
  const body = await page.locator('body').innerText()
  const match = body.match(/\/c\/([a-z0-9-]+)/i)
  if (match?.[1]) return match[1]

  // Fallback: slugify business name the same way many backends do
  const approx = businessName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return approx || preferred
}

async function loginProvider(page: Page, email: string): Promise<void> {
  const password = process.env.E2E_PASSWORD || 'E2eTest!Pass123'
  const redirect = encodeURIComponent('https://dashboard.ibistro.test.treex.com.mx/api/auth/callback')
  const returnTo = encodeURIComponent('/dashboard')
  const onIbistroHost = (url: URL | string) => {
    try {
      const host = typeof url === 'string' ? new URL(url).host : url.host
      return host === 'dashboard.ibistro.test.treex.com.mx'
    } catch {
      return false
    }
  }

  await page.goto(
    `https://test.treex.com.mx/login?app=ibistro&redirect_uri=${redirect}&return_to=${returnTo}`,
  )

  const emailBox = page.getByRole('textbox', { name: /^Email$/i })
  await expect(emailBox).toBeVisible({ timeout: 45_000 })
  await emailBox.fill(email)
  await page.getByRole('textbox', { name: /^Password$/i }).fill(password)
  await page.getByRole('button', { name: /^Sign in$/i }).first().click()

  // After password, either OTP or iBistro callback.
  await page.waitForURL(
    (url) => onIbistroHost(url) || url.pathname.includes('verify-otp'),
    { timeout: 60_000 },
  )
  if (page.url().includes('verify-otp')) {
    const { fetchOtpForEmail } = await import('./helpers/otp')
    await expect(
      page.getByRole('heading', { name: /Confirm your sign in|Verify/i }),
    ).toBeVisible({ timeout: 15_000 })
    const code = await fetchOtpForEmail(email)
    for (let i = 0; i < 6; i++) {
      await page.getByRole('textbox', { name: new RegExp(`Digit ${i + 1}`, 'i') }).fill(code[i] || '')
    }
    const verifyBtn = page.getByRole('button', { name: /Verify and continue|Verify/i })
    await expect(verifyBtn).toBeEnabled({ timeout: 10_000 })
    await verifyBtn.click()
  }

  // Match host only — login/OTP URLs embed dashboard.ibistro… inside redirect_uri.
  await page.waitForURL((url) => onIbistroHost(url), { timeout: 90_000 })
}
