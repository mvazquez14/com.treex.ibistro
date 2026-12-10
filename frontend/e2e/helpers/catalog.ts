import { expect, type Page } from '@playwright/test'

import { DASHBOARD_ORIGIN, NUNA_ORIGIN, ensurePngFixtures } from './fixtures'
import { DEFAULT_PRICING, pricingLabel, seedDeliveryZone, uploadMenuPhoto } from './onboarding'

async function ensureDashboard(page: Page) {
  const onApp = /dashboard\.ibistro\.test\.treex\.com\.mx/.test(page.url())
  const onOnboarding = /\/dashboard\/onboarding/.test(page.url())
  if (onApp && !onOnboarding && /\/dashboard/.test(page.url())) return

  if (!onApp) {
    const redirect = encodeURIComponent(`${DASHBOARD_ORIGIN}/api/auth/callback`)
    const returnTo = encodeURIComponent('/dashboard')
    await page
      .goto(`${NUNA_ORIGIN}/login?app=ibistro&redirect_uri=${redirect}&return_to=${returnTo}`, {
        waitUntil: 'commit',
      })
      .catch(() => undefined)
    await page.waitForURL(/dashboard\.ibistro\.test\.treex\.com\.mx/, { timeout: 90_000 })
  }

  if (/\/dashboard\/onboarding/.test(page.url())) {
    throw new Error(`Still on onboarding after complete: ${page.url()}`)
  }
  if (!/\/dashboard/.test(page.url())) {
    await page.goto(`${DASHBOARD_ORIGIN}/dashboard`, { waitUntil: 'domcontentloaded' }).catch(() => undefined)
  }
  await page.waitForURL(
    (url) =>
      /dashboard\.ibistro\.test\.treex\.com\.mx/.test(url.host) &&
      /\/dashboard/.test(url.pathname) &&
      !/\/onboarding/.test(url.pathname),
    { timeout: 60_000 },
  )
}

async function fillLabeled(page: Page, label: RegExp, value: string) {
  const field = page.getByLabel(label).or(page.getByRole('textbox', { name: label }))
  await field.first().fill(value)
}

async function saveChanges(page: Page) {
  const btn = page.getByRole('button', { name: /Guardar cambios|Guardar platillo|Guardar/i })
  await btn.first().click()
}

async function gotoDashboard(page: Page, path: string) {
  const target = path.startsWith('http') ? path : `${DASHBOARD_ORIGIN}${path.startsWith('/') ? '' : '/'}${path}`
  await page.goto(target, { waitUntil: 'domcontentloaded' }).catch(async (error) => {
    // Redirect chains (auth / trailing slash) often surface as net::ERR_ABORTED.
    if (!String(error).includes('ERR_ABORTED')) throw error
    await page.waitForLoadState('domcontentloaded').catch(() => undefined)
  })
  await ensureDashboard(page)
}

export async function fillCateringCatalog(page: Page): Promise<void> {
  await ensureDashboard(page)
  // Ingredient
  await gotoDashboard(page, '/dashboard/ingredients/nuevo')
  await expect(page.getByRole('heading', { name: /Nuevo insumo/i })).toBeVisible({ timeout: 30_000 })
  await fillLabeled(page, /^Nombre$/i, 'Tortilla de maíz E2E')
  await saveChanges(page)
  await page.waitForURL(/\/dashboard\/ingredients\/?$/, { timeout: 30_000 }).catch(() => undefined)

  // Recipe
  await gotoDashboard(page, '/dashboard/menu/recipes/nuevo')
  await fillLabeled(page, /^Nombre$/i, 'Tacos al pastor E2E')
  const portion = page.getByLabel(/Tamaño de porción/i)
  if (await portion.isVisible().catch(() => false)) await portion.fill('1')
  await saveChanges(page)
  await page.waitForURL(/\/dashboard\/menu\/recipes\/?$/, { timeout: 30_000 }).catch(() => undefined)

  await createPackage(page, {
    name: 'Paquete Banquete E2E',
    pricing: 'PER_GUEST',
    price: '350',
    photo: true,
  })
  await createExtra(page, 'Extra meseros E2E', '500')
  await createEquipment(page, 'Manteles redondos E2E')
}

export async function fillEventGiroCatalog(page: Page, giro: string): Promise<void> {
  await ensureDashboard(page)
  const pricing = DEFAULT_PRICING[giro] || 'PER_EVENT'
  await createPackage(page, {
    name: `Paquete ${giro} E2E`,
    pricing,
    price: pricing === 'PER_UNIT' ? '120' : '4500',
    photo: true,
  })
  await createExtra(page, `Extra ${giro} E2E`, '350')
  await createEquipment(page, `Equipo ${giro} E2E`)
}

export async function fillRestaurantCatalog(page: Page): Promise<void> {
  await ensureDashboard(page)
  await gotoDashboard(page, '/dashboard/menu-catalog')
  await expect(page.getByText(/Categorías de carta|Carta y variantes/i).first()).toBeVisible({ timeout: 30_000 })

  for (const name of ['Entradas', 'Platos Fuertes']) {
    const input = page.getByLabel(/Nueva categoría/i).or(page.getByPlaceholder(/Nueva categoría/i))
    await input.first().fill(name)
    await page.getByRole('button', { name: /^Agregar$/i }).click()
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible({ timeout: 10_000 })
  }

  const photoUrl = await uploadMenuPhoto(page)

  await createMenuItem(page, {
    category: 'Entradas',
    name: 'Guacamole E2E',
    price: '95',
    photoUrl,
    withVariants: true,
  })
  await createMenuItem(page, {
    category: 'Platos Fuertes',
    name: 'Arrachera E2E',
    price: '245',
    photoUrl,
    withVariants: true,
  })

  await seedDeliveryZone(page)
}

async function createPackage(
  page: Page,
  opts: { name: string; pricing: string; price: string; photo?: boolean },
) {
  await gotoDashboard(page, '/dashboard/menu/packages/nuevo')
  await expect(page.getByText(/Nuevo paquete/i).first()).toBeVisible({ timeout: 30_000 })

  if (opts.photo) {
    const fixtures = ensurePngFixtures()
    const file = page.locator('input[type="file"]').first()
    if (await file.count()) {
      await file.setInputFiles(fixtures['test-package.png'])
    }
  }

  await fillLabeled(page, /Nombre del paquete|^Nombre$/i, opts.name)

  const category = page.getByLabel(/^Categoría$/i)
  if (await category.isVisible().catch(() => false)) {
    await category.click()
    await page.getByRole('option').first().click().catch(async () => {
      await page.locator('[role="option"], [data-key]').first().click()
    })
  } else {
    // HeroUI Select trigger
    const catBtn = page.getByRole('button', { name: /Categoría|Seleccionar/i }).first()
    if (await catBtn.isVisible().catch(() => false)) {
      await catBtn.click()
      await page.getByRole('option').first().click()
    }
  }

  const pricingTrigger = page.getByLabel(/Tipo de cobro/i).or(page.getByRole('button', { name: /Tipo de cobro|Por /i }))
  if (await pricingTrigger.first().isVisible().catch(() => false)) {
    await pricingTrigger.first().click()
    await page.getByRole('option', { name: pricingLabel(opts.pricing) }).first().click()
  }

  await fillLabeled(page, /Precio/i, opts.price)
  await saveChanges(page)
  await expect(page.getByText(opts.name).first()).toBeVisible({ timeout: 30_000 }).catch(async () => {
    await gotoDashboard(page, '/dashboard/menu/packages')
    await expect(page.getByText(opts.name).first()).toBeVisible({ timeout: 30_000 })
  })
}

async function createExtra(page: Page, name: string, price: string) {
  await gotoDashboard(page, '/dashboard/menu/extras/nuevo')
  await expect(page.getByText(/Nuevo extra/i).first()).toBeVisible({ timeout: 30_000 })
  await fillLabeled(page, /^Nombre$/i, name)
  await fillLabeled(page, /^Precio$/i, price)
  await saveChanges(page)
  await gotoDashboard(page, '/dashboard/menu/extras')
  await expect(page.getByText(name).first()).toBeVisible({ timeout: 30_000 })
}

async function createEquipment(page: Page, name: string) {
  await gotoDashboard(page, '/dashboard/equipment/nuevo')
  await expect(page.getByText(/Nuevo equipo/i).first()).toBeVisible({ timeout: 30_000 })
  await fillLabeled(page, /^Nombre$/i, name)
  const stock = page.getByLabel(/Cantidad|Stock|Existencia/i)
  if (await stock.first().isVisible().catch(() => false)) await stock.first().fill('20')
  await saveChanges(page)
  await gotoDashboard(page, '/dashboard/equipment')
  await expect(page.getByText(name).first()).toBeVisible({ timeout: 30_000 })
}

async function createMenuItem(
  page: Page,
  opts: {
    category: string
    name: string
    price: string
    photoUrl: string
    withVariants?: boolean
  },
) {
  await page.getByRole('button', { name: /Nuevo platillo/i }).click()
  await expect(page.getByRole('heading', { name: /Nuevo platillo/i })).toBeVisible()

  // HeroUI Select trigger shows current value ("Entradas Elegir"), not "Categoría".
  const selected = page.getByRole('button', { name: new RegExp(`^${opts.category}\\b`, 'i') })
  if (!(await selected.isVisible().catch(() => false))) {
    const trigger = page.getByRole('button', { name: /Elegir|Entradas|Platos Fuertes/i })
    await trigger.first().click()
    await page.getByRole('option', { name: opts.category }).first().click()
  }

  await fillLabeled(page, /^Nombre$/i, opts.name)
  await fillLabeled(page, /Precio base|^Precio$/i, opts.price)
  const photo = page.getByRole('textbox', { name: /^Foto$/i })
  if (await photo.isVisible().catch(() => false)) await photo.fill(opts.photoUrl)

  if (opts.withVariants) {
    await page.getByRole('button', { name: /Grupo de variantes/i }).click()
    await page.getByLabel(/^Grupo$/i).first().fill('Elige tu término')
    const minField = page.getByLabel(/^Mín/i)
    const maxField = page.getByLabel(/^Máx/i)
    if (await minField.first().isVisible().catch(() => false)) await minField.first().fill('1')
    if (await maxField.first().isVisible().catch(() => false)) await maxField.first().fill('1')
    const optionInputs = page.getByLabel(/^Opción$/i)
    await optionInputs.first().fill('Término medio')
    const addOption = page.getByRole('button', { name: /\+ Opción/i })
    if (await addOption.first().isVisible().catch(() => false)) {
      await addOption.first().click()
      await page.getByLabel(/^Opción$/i).nth(1).fill('Bien cocido')
    }

    await page.getByRole('button', { name: /Grupo de variantes/i }).click()
    await page.getByLabel(/^Grupo$/i).nth(1).fill('Extras')
    if (await minField.nth(1).isVisible().catch(() => false)) await minField.nth(1).fill('0')
    if (await maxField.nth(1).isVisible().catch(() => false)) await maxField.nth(1).fill('3')
    await page.getByLabel(/^Opción$/i).last().fill('Queso extra')
    const deltaInputs = page.getByLabel(/^Delta$/i).or(page.getByPlaceholder(/\+\$/))
    if (await deltaInputs.last().isVisible().catch(() => false)) await deltaInputs.last().fill('35')
  }

  await page.getByRole('button', { name: /Guardar platillo/i }).first().click()
  await expect(page.getByText(opts.name).first()).toBeVisible({ timeout: 30_000 })
}
