import { expect, type Page } from '@playwright/test'

import {
  DASHBOARD_ORIGIN,
  DEFAULT_PASSWORD,
  NUNA_ORIGIN,
} from './fixtures'
import { fetchOtpForEmail } from './otp'

export type SignupInput = {
  email: string
  phone: string
  businessName: string
  firstName?: string
  lastName?: string
  password?: string
}

function nationalPhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.startsWith('52') && digits.length >= 12) return digits.slice(2)
  return digits
}

async function selectMexicoCountry(page: Page) {
  const countryBtn = page
    .getByRole('button', { name: /Country code|^\+\d+/i })
    .first()
  await countryBtn.click()
  await page.keyboard.type('Mexico', { delay: 40 })
  const mexico = page
    .getByRole('option', { name: /Mexico/i })
    .or(page.locator('[role="option"]', { hasText: /Mexico/i }))
  await mexico.first().waitFor({ state: 'visible', timeout: 8_000 })
  await mexico.first().click()
}

async function stripeCheckoutRoot(page: Page) {
  await expect(page.getByText(/iBistro|TreeX|Starter|days free/i).first()).toBeVisible({ timeout: 30_000 })
  const deadline = Date.now() + 45_000
  while (Date.now() < deadline) {
    for (const frame of page.frames()) {
      const email = frame.getByRole('textbox', { name: /^Email$/i })
      if (await email.isVisible().catch(() => false)) return frame
    }
    await page.waitForTimeout(500)
  }
  throw new Error('Stripe checkout email field not found in any frame')
}

async function fillStripeCheckout(page: Page, email: string, cardholder: string) {
  const checkout = await stripeCheckoutRoot(page)

  await checkout.getByRole('textbox', { name: /^Email$/i }).fill(email)

  const cardNumber = checkout.getByRole('textbox', { name: /Card number/i })
  await cardNumber.waitFor({ state: 'visible', timeout: 20_000 })
  await cardNumber.click()
  await cardNumber.pressSequentially('4242424242424242', { delay: 20 })

  const expiry = checkout.getByRole('textbox', { name: /Expiration/i })
  await expiry.click()
  await expiry.pressSequentially('1234', { delay: 20 })

  const cvc = checkout.getByRole('textbox', { name: /Security code/i })
  await cvc.click()
  await cvc.pressSequentially('123', { delay: 20 })

  const name = checkout.getByRole('textbox', { name: /Name on card/i })
  if (await name.isVisible().catch(() => false)) {
    await name.fill(cardholder)
  }

  // Mexico often reveals a postal field after country is MX.
  const country = checkout.locator('select').filter({ has: checkout.locator('option[value="MX"]') }).first()
  if (await country.isVisible().catch(() => false)) {
    await country.selectOption('MX').catch(() => undefined)
  }

  const postal = checkout.getByRole('textbox', { name: /ZIP|Postal|C\.?P\.?|código postal/i })
  await postal.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined)
  if (await postal.isVisible().catch(() => false)) {
    await postal.fill('45047')
  }

  const pay = checkout.getByRole('button', { name: /^Start trial$/i })
  await pay.waitFor({ state: 'visible', timeout: 20_000 })
  await pay.scrollIntoViewIfNeeded()
  // Don't hard-block on enabled — Stripe sometimes keeps aria-disabled briefly.
  for (let attempt = 0; attempt < 10; attempt++) {
    if (await pay.isEnabled().catch(() => false)) break
    await page.waitForTimeout(500)
  }
  await pay.click({ timeout: 15_000 })
}

async function completeAccountForm(page: Page, input: SignupInput) {
  await page.waitForURL(/\/(complete-account|signup|login)/, { timeout: 60_000 })
  const password = input.password || DEFAULT_PASSWORD

  // Existing Nuna user paying again → login + claim checkout session.
  if (await page.getByRole('heading', { name: /Welcome back/i }).isVisible({ timeout: 5_000 }).catch(() => false)) {
    await page.getByRole('textbox', { name: /^Email$/i }).fill(input.email)
    await page.getByRole('textbox', { name: /^Password$/i }).fill(password)
    await page.getByRole('button', { name: /^Sign in$/i }).first().click()
    return
  }

  // Paid checkout → create account
  if (await page.getByRole('link', { name: /Sign up/i }).isVisible().catch(() => false) &&
      !(await page.getByRole('heading', { name: /Create your account/i }).isVisible().catch(() => false))) {
    await page.getByRole('link', { name: /Sign up/i }).click()
  }

  await expect(page.getByRole('heading', { name: /Create your account/i })).toBeVisible({
    timeout: 30_000,
  })
  const firstName = input.firstName || 'Mario'
  const lastName = input.lastName || 'E2E'

  await page.getByRole('textbox', { name: /First name/i }).fill(firstName)
  await page.getByRole('textbox', { name: /Last name/i }).fill(lastName)

  const emailField = page.getByRole('textbox', { name: /^Email$/i })
  if (!(await emailField.isDisabled().catch(() => false))) {
    const currentEmail = await emailField.inputValue().catch(() => '')
    if (!currentEmail) await emailField.fill(input.email)
  }

  await selectMexicoCountry(page)
  await page.getByRole('textbox', { name: /Cell phone number|Phone number/i }).fill(nationalPhoneDigits(input.phone))
  await page.getByRole('textbox', { name: /^Password$/i }).fill(password)
  await page.getByRole('textbox', { name: /Confirm password/i }).fill(password)

  await page.getByRole('button', { name: /^Sign up$/i }).first().click()

  const duplicate = page.getByText(/already exists/i)
  if (await duplicate.isVisible({ timeout: 3_000 }).catch(() => false)) {
    throw new Error(`Nuna rejected signup (duplicate email/phone): ${input.email} / ${input.phone}`)
  }
}

async function verifyOtp(page: Page, email: string) {
  // Login/claim flows sometimes skip OTP when the session is already verified.
  const reachedOtp = await page.waitForURL(/\/verify-otp/, { timeout: 45_000 }).then(() => true).catch(() => false)
  if (!reachedOtp) {
    if (/dashboard\.(ibistro\.)?test\.treex\.com\.mx|\/dashboard/.test(page.url())) return
    throw new Error(`Expected /verify-otp after signup/login, got ${page.url()}`)
  }

  await expect(page.getByRole('heading', { name: /Verify/i })).toBeVisible({ timeout: 15_000 })
  const code = await fetchOtpForEmail(email)
  const digits = code.replace(/\D/g, '').slice(0, 6).split('')

  for (let i = 0; i < 6; i++) {
    const box = page.getByRole('textbox', { name: new RegExp(`Digit ${i + 1}`, 'i') })
    await box.fill(digits[i] || '')
  }

  const submit = page.getByRole('button', { name: /Verify and continue|Verify|Continuar/i })
  await expect(submit).toBeEnabled({ timeout: 10_000 })
  await submit.click()
}

/**
 * Marketing CTA → Stripe Checkout (trial) → complete-account → OTP → iBistro dashboard/onboarding.
 */
export async function signupAndPayWithStripe(page: Page, input: SignupInput): Promise<void> {
  const cardholder = `${input.firstName || 'Mario'} ${input.lastName || 'E2E'}`

  // baseURL path is /ibistro — goto('/') would drop to the TreeX marketing root.
  const marketingUrl = process.env.E2E_BASE_URL || `${NUNA_ORIGIN}/ibistro`
  await page.goto(marketingUrl)
  await expect(
    page.getByRole('heading', { name: /events and hospitality|eventos|precisi[oó]n/i }).first(),
  ).toBeVisible({ timeout: 30_000 })

  // Hero CTAs only scroll; the pricing-card trial button starts Stripe Checkout.
  const pricing = page.locator('#pricing, section').filter({ hasText: /Plans and subscriptions|Planes y suscripciones|All-Inclusive|Todo Incluido/i })
  const startTrial = pricing
    .getByRole('button', { name: /Start 7 Days Free|Comenzar 7 d[ií]as gratis/i })
    .or(page.getByRole('button', { name: /^Start 7 Days Free$/i }))
  await startTrial.first().scrollIntoViewIfNeeded()
  await expect(startTrial.first()).toBeEnabled({ timeout: 45_000 })

  const checkoutPromise = page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 })
  await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes('/billing/checkout-session') && res.request().method() === 'POST',
      { timeout: 45_000 },
    ).catch(() => null),
    startTrial.first().click(),
  ])
  await checkoutPromise

  await fillStripeCheckout(page, input.email, cardholder)
  await completeAccountForm(page, input)
  await verifyOtp(page, input.email)

  // OTP may land on Nuna's own dashboard (dashboard.test.treex.com.mx). Resume into iBistro
  // via the login bridge with the registered redirect_uri.
  const onIbistroHost = (url: URL | string) => {
    try {
      const host = typeof url === 'string' ? new URL(url).host : url.host
      return host === 'dashboard.ibistro.test.treex.com.mx'
    } catch {
      return false
    }
  }
  await page.waitForTimeout(1_000)
  for (let attempt = 0; attempt < 3 && !onIbistroHost(page.url()); attempt++) {
    const redirect = encodeURIComponent(`${DASHBOARD_ORIGIN}/api/auth/callback`)
    const returnTo = encodeURIComponent('/dashboard/onboarding')
    await page.goto(
      `${NUNA_ORIGIN}/login?app=ibistro&redirect_uri=${redirect}&return_to=${returnTo}`,
      { waitUntil: 'domcontentloaded' },
    ).catch(() => undefined)
    await page.waitForURL((url) => onIbistroHost(url), { timeout: 30_000 }).catch(() => undefined)
    if (onIbistroHost(page.url())) break
    // Direct hit — iBistro should bounce through Nuna and back with a session cookie.
    await page.goto(`${DASHBOARD_ORIGIN}/dashboard/onboarding`, { waitUntil: 'domcontentloaded' }).catch(() => undefined)
    await page.waitForURL((url) => onIbistroHost(url), { timeout: 20_000 }).catch(() => undefined)
  }
  await page.waitForURL(
    (url) => onIbistroHost(url) && url.pathname.includes('/dashboard'),
    { timeout: 90_000 },
  )
  if (!/\/onboarding/.test(page.url())) {
    await page.goto(`${DASHBOARD_ORIGIN}/dashboard/onboarding`, { waitUntil: 'domcontentloaded' }).catch(() => undefined)
    await page.waitForURL((url) => onIbistroHost(url) && /\/onboarding/.test(url.pathname), {
      timeout: 30_000,
    })
  }
}
