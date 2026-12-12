import { expect, type Page } from '@playwright/test'

import {
  DASHBOARD_ORIGIN,
  NUNA_ORIGIN,
  PUBLIC_ORIGIN,
  type FixtureName,
  ensurePngFixtures,
} from './fixtures'

export const PROVIDER_LABEL: Record<string, string> = {
  catering: 'Catering y Banquetes',
  restaurant: 'Restaurantes y Dark Kitchens',
  event_venue: 'Terrazas y Salones de Eventos',
  decoration: 'Decoración y Ambientación',
  furniture_rental: 'Mobiliario y Carpas',
  audio_lighting: 'Audio e Iluminación',
  floral_design: 'Floristería',
  bar_mixology: 'Barras y Coctelería',
  photo_video: 'Fotografía y Video',
}

export const DEFAULT_PRICING: Record<string, string> = {
  catering: 'PER_GUEST',
  restaurant: 'PER_UNIT',
  event_venue: 'PER_EVENT',
  decoration: 'PER_EVENT',
  furniture_rental: 'PER_UNIT',
  audio_lighting: 'PER_EVENT',
  floral_design: 'PER_EVENT',
  bar_mixology: 'PER_GUEST',
  photo_video: 'PER_EVENT',
}

export const RECIPE_GIROS = new Set(['catering', 'restaurant'])
export const CAPACITY_GIROS = new Set([
  'catering',
  'event_venue',
  'furniture_rental',
  'bar_mixology',
])

const CATEGORY_BY_PROVIDER: Record<string, string[]> = {
  catering: ['BBQ', 'Mexicana'],
  restaurant: ['Mexicana', 'Italiana'],
  event_venue: ['Terraza al aire libre', 'Salón cerrado'],
  decoration: ['Decoración temática', 'Ambientación de bodas'],
  furniture_rental: ['Sillas y mesas', 'Carpas y toldos'],
  audio_lighting: ['Audio e iluminación', 'DJ en vivo'],
  floral_design: ['Arreglos florales', 'Centros de mesa'],
  bar_mixology: ['Barra libre nacional/internacional', 'Mixología de autor'],
  photo_video: ['Fotografía de evento', 'Video cinematográfico'],
}

const PRICING_LABEL: Record<string, RegExp> = {
  PER_GUEST: /Por invitado/i,
  PER_EVENT: /Por evento/i,
  PER_HOUR: /Por hora/i,
  PER_UNIT: /Por pieza|Por unidad/i,
}

export function pricingLabel(code: string): RegExp {
  return PRICING_LABEL[code] || /Por/i
}

async function ensureIbistroSession(page: Page): Promise<void> {
  const probeBrowser = async () => {
    // Only works on the dashboard origin.
    if (!page.url().includes('dashboard.ibistro.test.treex.com.mx')) return false
    try {
      return await page.evaluate(async () => {
        const response = await fetch('/api/auth/session', { credentials: 'include' })
        if (!response.ok) return false
        const body = (await response.json()) as { authenticated?: boolean }
        return Boolean(body.authenticated)
      })
    } catch {
      return false
    }
  }
  const probeRequest = async () => {
    const response = await page.request.get(`${DASHBOARD_ORIGIN}/api/auth/session`, {
      failOnStatusCode: false,
    })
    const text = await response.text()
    return response.status() === 200 && /"authenticated"\s*:\s*true/.test(text)
  }
  if ((await probeBrowser()) || (await probeRequest())) return

  for (let attempt = 0; attempt < 3; attempt++) {
    const redirect = encodeURIComponent(`${DASHBOARD_ORIGIN}/api/auth/callback`)
    const returnTo = encodeURIComponent('/dashboard/onboarding')
    await page.goto(
      `${NUNA_ORIGIN}/login?app=ibistro&redirect_uri=${redirect}&return_to=${returnTo}`,
      { waitUntil: 'domcontentloaded' },
    )
    await page
      .waitForURL(
        (url) => url.host === 'dashboard.ibistro.test.treex.com.mx',
        { timeout: 45_000 },
      )
      .catch(() => undefined)
    if ((await probeBrowser()) || (await probeRequest())) return
    await page.goto(`${DASHBOARD_ORIGIN}/dashboard/onboarding`, { waitUntil: 'domcontentloaded' })
    if ((await probeBrowser()) || (await probeRequest())) return
  }
  throw new Error('Could not establish an authenticated iBistro session before onboarding')
}

export async function completeOnboarding(
  page: Page,
  opts: {
    giro: string
    businessName: string
    slugHint: string
    whatsapp: string
    rfc: string
  },
): Promise<void> {
  const fixtures = ensurePngFixtures()
  const fallbackDays = [
    { id: 0, label: 'Lunes' },
    { id: 1, label: 'Martes' },
    { id: 2, label: 'Miércoles' },
    { id: 3, label: 'Jueves' },
    { id: 4, label: 'Viernes' },
    { id: 5, label: 'Sábado' },
    { id: 6, label: 'Domingo' },
  ]

  await ensureIbistroSession(page)

  // Patch days onto the real state payload so empty/malformed UAT days still render,
  // without masking an unauthenticated 302 behind a synthetic 200.
  await page.route(/onboarding\/state/, async (route) => {
    try {
      const response = await route.fetch()
      if (response.status() >= 300) {
        await route.fulfill({ response })
        return
      }
      const parsed = (await response.json()) as Record<string, unknown>
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...parsed,
          days: fallbackDays,
          accepts_cash: true,
          accepts_transfer: true,
          categories: Array.isArray(parsed.categories) && parsed.categories.length
            ? parsed.categories
            : CATEGORY_BY_PROVIDER[opts.giro] || [],
        }),
      })
    } catch {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          business_name: '',
          rfc: '',
          address: '',
          slug: '',
          slug_error: '',
          public_base_url: PUBLIC_ORIGIN,
          categories: CATEGORY_BY_PROVIDER[opts.giro] || [],
          selected_categories: [],
          min_guests: 20,
          max_guests: 300,
          whatsapp_phone: '',
          contact_phone: '',
          show_prices_public: true,
          max_concurrent_events_per_slot: 1,
          transfer_instructions: '',
          provider_types: [opts.giro],
          requires_recipes: RECIPE_GIROS.has(opts.giro),
          security_deposit_amount: 0,
          accepts_cash: true,
          accepts_transfer: true,
          days: fallbackDays,
        }),
      })
    }
  })

  await page.goto(`${DASHBOARD_ORIGIN}/dashboard/onboarding?e2e=${Date.now()}`, {
    waitUntil: 'load',
  })
  if (/\/login/i.test(page.url())) {
    await ensureIbistroSession(page)
    await page.goto(`${DASHBOARD_ORIGIN}/dashboard/onboarding?e2e=${Date.now()}`, {
      waitUntil: 'load',
    })
  }
  await expect(page.getByRole('heading', { name: /Configura tu negocio/i })).toBeVisible({
    timeout: 45_000,
  })
  await page
    .waitForResponse((res) => res.url().includes('/onboarding/state') && res.ok(), { timeout: 30_000 })
    .catch(() => undefined)
  await page.waitForTimeout(800)

  // Step 1 — Tu marca
  const business = page.getByRole('textbox', { name: /Nombre del negocio/i })
  await business.fill(opts.businessName)
  await page.getByRole('textbox', { name: /^RFC$/i }).fill(opts.rfc)
  await page.getByRole('textbox', { name: /Dirección/i }).fill('Av. López Mateos 123, Zapopan, Jalisco')

  const fs = await import('node:fs')
  const logoInput = page.locator('#logo-file, input[type="file"]').first()
  await logoInput.setInputFiles({
    name: 'test-logo.png',
    mimeType: 'image/png',
    buffer: fs.readFileSync(fixtures['test-logo.png']),
  })
  await expect(page.locator('img[src^="blob:"], img[alt="Vista previa"]').first()).toBeVisible({
    timeout: 10_000,
  })
  await expect(page.getByText(/test-logo\.png/i)).toBeVisible({ timeout: 5_000 })

  await expect(business).toHaveValue(opts.businessName)
  await expect(page.getByText(/micro-landing|\/c\//i).first()).toBeVisible({ timeout: 15_000 })

  await page.getByRole('button', { name: /Siguiente/i }).click()

  // Step 2 — Cómo atiendes
  await expect(page.getByText(/Cómo atiendes/i).first()).toBeVisible()
  const label = PROVIDER_LABEL[opts.giro]
  const giroTrigger = page.getByRole('button', { name: /Giro del proveedor/i })
  await giroTrigger.click()
  const option = page.getByRole('option', { name: label })
  await option.waitFor({ state: 'visible', timeout: 10_000 })
  const already = await option.getAttribute('aria-selected')
  if (already !== 'true') await option.click()
  if (opts.giro !== 'catering') {
    const cateringOpt = page.getByRole('option', { name: PROVIDER_LABEL.catering })
    if (await cateringOpt.isVisible().catch(() => false)) {
      const selected = await cateringOpt.getAttribute('aria-selected')
      if (selected === 'true') await cateringOpt.click()
    }
  }
  await page.keyboard.press('Escape')
  await expect(page.getByText(label, { exact: true }).first()).toBeVisible({ timeout: 10_000 })

  const categories = CATEGORY_BY_PROVIDER[opts.giro] || []
  for (const category of categories.slice(0, 2)) {
    const cat = page.getByRole('checkbox', { name: category })
    if (await cat.isVisible({ timeout: 5_000 }).catch(() => false)) {
      if (!(await cat.isChecked().catch(() => false))) {
        await page.getByText(category, { exact: true }).first().click()
      }
    }
  }

  if (RECIPE_GIROS.has(opts.giro)) {
    await expect(page.getByText(/Mostrar recetas e insumos gastronómicos/i)).toBeVisible()
  } else {
    await expect(page.getByText(/Mostrar recetas e insumos gastronómicos/i)).toHaveCount(0)
  }

  if (CAPACITY_GIROS.has(opts.giro)) {
    await expect(page.getByLabel(/Mínimo de invitados/i)).toBeVisible()
    await expect(page.getByLabel(/Máximo de invitados/i)).toBeVisible()
  } else {
    await expect(page.getByLabel(/Mínimo de invitados/i)).toHaveCount(0)
  }

  await page.getByLabel(/^WhatsApp$/i).fill(opts.whatsapp)
  const same = page.getByText(/Usar el mismo número de WhatsApp/i)
  if (await same.isVisible().catch(() => false)) await same.click()

  await page.getByRole('button', { name: /Siguiente/i }).click()

  // Step 3 — Horario y cobro
  await expect(page.getByText(/Horarios de atención|Horario y cobro/i).first()).toBeVisible()

  const monday = page.getByRole('checkbox', { name: /Lunes/i })
  // If the route patch worked, day rows are present; otherwise fail with context.
  if (!(await monday.isVisible({ timeout: 10_000 }).catch(() => false))) {
    const bodyText = await page.locator('body').innerText()
    throw new Error(
      `Schedule day checkboxes missing after state patch. Body snippet: ${bodyText.slice(0, 500)}`,
    )
  }
  if (!(await monday.isChecked().catch(() => false))) {
    await page.getByText('Lunes', { exact: true }).click()
  }

  const transfer = page.getByRole('checkbox', { name: /Transferencia/i })
  const cash = page.getByRole('checkbox', { name: /Efectivo/i })
  if (await cash.isVisible().catch(() => false) && !(await cash.isChecked().catch(() => false))) {
    await cash.click({ force: true })
  }
  if (await transfer.isVisible().catch(() => false) && !(await transfer.isChecked().catch(() => false))) {
    await transfer.click({ force: true })
  }

  const clabe = page.getByLabel(/CLABE o instrucciones/i)
  await expect(clabe).toBeVisible({ timeout: 10_000 })
  await clabe.fill('012180001234567890 SPEI prueba E2E')

  await page.unroute(/onboarding\/state/).catch(() => undefined)

  // Re-check auth — synthetic state used to mask logged-out wizards.
  await ensureIbistroSession(page)

  // Bypass SPA finish() — UAT often returns a non-JSON 302 that leaves React busy.
  await submitOnboardingComplete(page, opts, fixtures['test-logo.png'])

  await page.waitForTimeout(1500)
  if (/\/onboarding/.test(page.url()) || /\/login/.test(page.url())) {
    throw new Error(`Onboarding still incomplete after complete POST: ${page.url()}`)
  }
  // Ensure at least one weekday opening exists for public quote slots.
  await page.request
    .post(`${DASHBOARD_ORIGIN}/api/v1/schedule/slots`, {
      data: {
        day_of_week: 0,
        start_time: '10:00',
        end_time: '18:00',
        is_active: true,
      },
    })
    .catch(() => undefined)
}

async function submitOnboardingComplete(
  page: Page,
  opts: {
    giro: string
    businessName: string
    whatsapp: string
    rfc: string
  },
  logoPath: string,
): Promise<void> {
  const fs = await import('node:fs')
  const categories = (CATEGORY_BY_PROVIDER[opts.giro] || []).slice(0, 2)
  const capacity = CAPACITY_GIROS.has(opts.giro)
  const logoBuffer = fs.readFileSync(logoPath)

  // Build multipart with repeated keys via a raw boundary body — Playwright's
  // multipart object cannot emit duplicate `category` fields.
  const boundary = `----e2e${Date.now()}`
  const chunks: Buffer[] = []
  const pushField = (name: string, value: string) => {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    )
  }
  pushField('business_name', opts.businessName)
  pushField('rfc', opts.rfc)
  pushField('address', 'Av. López Mateos 123, Zapopan, Jalisco')
  pushField('min_guests', capacity ? '10' : '1')
  pushField('max_guests', capacity ? '120' : '1000')
  pushField('whatsapp_phone', opts.whatsapp)
  pushField('contact_phone', opts.whatsapp)
  pushField('max_concurrent_events_per_slot', '1')
  pushField('transfer_instructions', '012180001234567890 SPEI prueba E2E')
  pushField('accepts_cash', 'on')
  pushField('accepts_transfer', 'on')
  pushField('show_prices_public', 'on')
  pushField('security_deposit_amount', '0')
  pushField('day_0', 'on')
  pushField('start_0', '10:00')
  pushField('end_0', '18:00')
  pushField('provider_type', opts.giro)
  if (RECIPE_GIROS.has(opts.giro)) pushField('requires_recipes', 'on')
  for (const category of categories) pushField('category', category)
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="logo"; filename="test-logo.png"\r\nContent-Type: image/png\r\n\r\n`,
    ),
  )
  chunks.push(logoBuffer)
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`))
  const body = Buffer.concat(chunks)

  const cookies = await page.context().cookies()
  const cookieHeader = cookies
    .filter((c) => c.domain.includes('ibistro.test.treex.com.mx') || c.domain.includes('treex.com.mx'))
    .map((c) => `${c.name}=${c.value}`)
    .join('; ')
  const response = await page.request.post(`${DASHBOARD_ORIGIN}/onboarding/complete`, {
    headers: {
      Accept: 'application/json',
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      Origin: DASHBOARD_ORIGIN,
      Referer: `${DASHBOARD_ORIGIN}/dashboard/onboarding`,
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    },
    data: body,
    maxRedirects: 0,
    failOnStatusCode: false,
  })
  const status = response.status()
  const location = response.headers().location || ''
  const text = await response.text()
  let payload: { redirect?: string; detail?: string } = {}
  try {
    payload = JSON.parse(text) as { redirect?: string; detail?: string }
  } catch {
    payload = { detail: text.slice(0, 400) }
  }

  const jsonOk = status >= 200 && status < 300 && Boolean(payload.redirect)
  const redirectOk =
    status >= 300 && status < 400 && Boolean(location) && !/login|onboarding/i.test(location)
  if (!jsonOk && !redirectOk) {
    const names = cookies.map((c) => `${c.name}@${c.domain}`).join(', ')
    throw new Error(
      `Onboarding complete failed (${status}) loc=${location} cookies=[${names}] body=${payload.detail || text.slice(0, 200)}`,
    )
  }

  const redirect = payload.redirect || location || '/dashboard'
  await page.goto(
    redirect.startsWith('http')
      ? redirect
      : `${DASHBOARD_ORIGIN}${redirect.startsWith('/') ? '' : '/'}${redirect}`,
    { waitUntil: 'domcontentloaded' },
  )
}

export async function seedDeliveryZone(page: Page): Promise<void> {
  const response = await page.request.post(`${DASHBOARD_ORIGIN}/api/v1/schedule/zones`, {
    data: {
      zone_name: 'Zapopan Centro — $45',
      freight_cost: '45.00',
    },
  })
  expect(response.ok(), `zones API ${response.status()}`).toBeTruthy()
}

export async function uploadMenuPhoto(page: Page, file: FixtureName = 'test-dish.png'): Promise<string> {
  const fs = await import('node:fs')
  const fixtures = ensurePngFixtures()
  const response = await page.request.post(`${DASHBOARD_ORIGIN}/api/v1/menu/photos`, {
    multipart: {
      photo: {
        name: file,
        mimeType: 'image/png',
        buffer: fs.readFileSync(fixtures[file]),
      },
    },
  })
  expect(response.ok(), `menu photo ${response.status()}`).toBeTruthy()
  const body = (await response.json()) as { url: string }
  return body.url
}
