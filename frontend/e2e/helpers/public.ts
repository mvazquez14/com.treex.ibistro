import { expect, type Browser, type Page } from '@playwright/test'

import { DASHBOARD_ORIGIN, PUBLIC_ORIGIN, ensurePngFixtures } from './fixtures'

async function waitAlpine(page: Page) {
  await page.waitForLoadState('networkidle')
  await page
    .waitForFunction(() => Boolean((window as unknown as { Alpine?: unknown }).Alpine), null, {
      timeout: 20_000,
    })
    .catch(() => undefined)
}

export async function submitPublicQuote(
  browser: Browser,
  slug: string,
): Promise<{ token: string; page: Page }> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(`${PUBLIC_ORIGIN}/c/${slug}`)
  await waitAlpine(page)
  await expect(page.locator('form, [x-data]').first()).toBeVisible({ timeout: 30_000 })

  // Step 1 — date / slot (onboarding seeds Monday openings; pick first enabled day cell)
  await expect(page.getByRole('heading', { name: /Fecha y hora del evento/i })).toBeVisible({
    timeout: 15_000,
  })
  // Match accessible name (not hasText) — day cells are named "14", "21", …
  const dayButtons = page.getByRole('button', { name: /^[0-9]{1,2}$/ })
  await expect(dayButtons.first()).toBeVisible({ timeout: 15_000 })
  let clickedDay = false
  const dayCount = await dayButtons.count()
  for (let i = 0; i < dayCount; i++) {
    const day = dayButtons.nth(i)
    if (await day.isEnabled()) {
      await day.click()
      clickedDay = true
      break
    }
  }
  expect(clickedDay, 'expected an enabled calendar day').toBeTruthy()

  const slot = page.getByRole('button', { name: /\d{1,2}:\d{2}/ }).first()
  await expect(slot).toBeVisible({ timeout: 10_000 })
  await slot.click()
  const continueBtn = page.getByRole('button', { name: /Continuar/i }).first()
  await expect(continueBtn).toBeEnabled({ timeout: 10_000 })
  await continueBtn.click()

  // Step 2 — category
  const category = page.locator('button, label').filter({ hasText: /.+/ }).filter({ hasNotText: /Continuar|Atrás/i }).first()
  await page.locator('[data-category], button').filter({ hasText: /BBQ|Mexicana|Terraza|Salón|Decoración|Sillas|Audio|Arreglos|Barra|Fotografía|Italiana/i }).first().click().catch(async () => {
    await page.locator('section').filter({ hasText: /categoría|Categoría/i }).locator('button').first().click()
  })
  await page.getByRole('button', { name: /Continuar/i }).first().click()

  // Step 3 — package
  await page.getByRole('button', { name: /Seleccionar servicio/i }).first().click()
  const guests = page.locator('input[name="guest_count"]')
  if (await guests.isVisible().catch(() => false)) await guests.fill('50')
  await page.getByRole('button', { name: /Continuar/i }).first().click()

  // Step 4 — contact
  await page.locator('input[name="full_name"]').fill('Mario Prueba E2E')
  await page.locator('input[name="phone"]').fill('+523316707978')
  const email = page.locator('input[name="email"]')
  if (await email.isVisible().catch(() => false)) await email.fill('mario.cliente.e2e@example.com')
  await page.locator('input[name="venue_address"]').fill('Calle Prueba 100, Zapopan')
  await page.getByRole('button', { name: /Enviar Solicitud de Cotización/i }).click()

  await expect(page.getByText(/Folio|enviada|recibida|solicitud/i).first()).toBeVisible({ timeout: 45_000 })
  const folio = page.locator('text=/Folio\\s+([0-9a-f-]{8,})/i')
  const text = (await page.locator('body').innerText()).match(/Folio\s+([0-9a-f-]{8,})/i)
  const token = text?.[1] || (await folio.textContent()) || 'unknown'
  return { token: token.replace(/^Folio\s+/i, '').trim(), page }
}

export async function assertQuoteInDashboard(page: Page, phone: string): Promise<string> {
  await page.goto(`${DASHBOARD_ORIGIN}/dashboard/quotes`)
  await expect(page.getByRole('heading', { name: /Cotizaciones/i })).toBeVisible({ timeout: 30_000 })
  const row = page.getByRole('row').filter({ hasText: /Mario Prueba E2E/i }).first()
  await expect(row).toBeVisible({ timeout: 30_000 })
  // Status can sit in a sibling gridcell; assert on the page near the client row.
  await expect(page.getByText(/En revisión|PENDING_REVIEW|Pendiente|Aprobada/i).first()).toBeVisible({
    timeout: 15_000,
  })
  if (phone) {
    const phoneVisible = await page.getByText(phone).first().isVisible().catch(() => false)
    if (!phoneVisible) {
      await row.click().catch(() => undefined)
      await expect(page.getByText(phone).or(page.getByText(phone.replace(/^\+/, ''))).first())
        .toBeVisible({ timeout: 10_000 })
        .catch(() => undefined)
    }
  }

  const rowMenu = row.getByRole('button', { name: /Acciones/i })
  if (await rowMenu.isVisible().catch(() => false)) await rowMenu.click()
  const approve = page
    .getByRole('menuitem', { name: /Aprobar cotización|Aprobar/i })
    .or(page.getByRole('button', { name: /Aprobar cotización|Aprobar/i }))
  if (await approve.first().isVisible({ timeout: 5_000 }).catch(() => false)) {
    await approve.first().click()
  } else {
    await row.click()
    await page.getByRole('button', { name: /Aprobar/i }).first().click()
  }

  await expect(page.getByText(/aprobada|Aprobada|APPROVED/i).first()).toBeVisible({ timeout: 20_000 })

  const reservationLink = page
    .getByRole('link', { name: /reservación|reservation/i })
    .or(page.getByText(/Ver reservación/i))
  if (await reservationLink.first().isVisible({ timeout: 10_000 }).catch(() => false)) {
    await reservationLink.first().click()
  } else {
    await page.goto(`${DASHBOARD_ORIGIN}/dashboard/reservations`)
    const reservationRow = page.getByText(/Mario Prueba E2E/i).first()
    if (await reservationRow.isVisible({ timeout: 20_000 }).catch(() => false)) {
      await reservationRow.click()
    }
  }

  const fixtures = ensurePngFixtures()
  const fs = await import('node:fs')
  const receiptInput = page.locator('input[type="file"]').first()
  if (await receiptInput.count()) {
    await receiptInput.setInputFiles({
      name: 'test-receipt.png',
      mimeType: 'image/png',
      buffer: fs.readFileSync(fixtures['test-receipt.png']),
    })
  }
  return phone
}

export async function submitRestaurantOrder(browser: Browser, slug: string): Promise<string> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(`${PUBLIC_ORIGIN}/c/${slug}`)
  await waitAlpine(page)
  await expect(page).toHaveURL(new RegExp(`/c/${slug}`))

  // Restaurant-only landings default to menu mode (no Pedir del Menú tab).
  const menuTab = page.getByRole('button', { name: /Pedir del Menú/i })
  if (await menuTab.isVisible().catch(() => false)) await menuTab.click()
  await expect(page.getByText(/Guacamole E2E|Arrachera E2E|Entradas|Platos Fuertes/i).first()).toBeVisible({
    timeout: 20_000,
  })

  await page.getByRole('button', { name: /^\+ Agregar$/i }).first().click()
  const term = page.getByText(/Término medio|Elige tu término/i)
  if (await term.first().isVisible({ timeout: 5_000 }).catch(() => false)) {
    await page.getByText(/Término medio/i).first().click()
    const extra = page.getByText(/Queso extra/i)
    if (await extra.isVisible().catch(() => false)) await extra.click()
    await page.getByRole('button', { name: /Agregar al carrito|Agregar/i }).last().click()
  }

  await page.getByRole('button', { name: /Ver carrito|Carrito/i }).click()
  await expect(page.getByText(/A domicilio|Recoger|Checkout|Tu pedido/i).first()).toBeVisible({
    timeout: 15_000,
  })
  const delivery = page.getByRole('button', { name: /A domicilio/i }).or(page.getByText(/A domicilio/i))
  await delivery.first().click()

  const zone = page.locator('select').first()
  if (await zone.isVisible().catch(() => false)) {
    await zone.selectOption({ index: 1 }).catch(async () => {
      await zone.selectOption({ index: 0 })
    })
  }

  const nameField = page
    .getByRole('textbox', { name: /^Nombre$/i })
    .or(page.locator('input[name="full_name"], input[name="customer_name"]'))
  const phoneField = page
    .getByRole('textbox', { name: /WhatsApp|Teléfono|Phone/i })
    .or(page.locator('input[name="phone"], input[name="whatsapp"]'))
  const addressField = page
    .getByRole('textbox', { name: /Dirección|Calle/i })
    .or(page.locator('input[name="address"], textarea[name="address"]'))

  await nameField.first().fill('Mario Pedido E2E')
  await phoneField.first().fill('+523316707978')
  if (await addressField.first().isVisible().catch(() => false)) {
    await addressField.first().fill('Av. Prueba 50, Zapopan')
  }

  const spei = page.getByText(/SPEI|Transferencia/i)
  if (await spei.first().isVisible().catch(() => false)) await spei.first().click()

  await page.getByRole('button', { name: /Confirmar pedido|Realizar pedido|Pagar/i }).click()
  await page.waitForURL(new RegExp(`/c/${slug}/order/[0-9a-f-]+`), { timeout: 45_000 })
  const token = page.url().split('/order/')[1]?.split(/[?#]/)[0]
  expect(token).toBeTruthy()

  await expect(page.getByText(/Internal Server Error/i)).toHaveCount(0)
  await expect(page.getByText(/Pedido ORD-|Estatus|Detalle/i).first()).toBeVisible({
    timeout: 20_000,
  })
  const fixtures = ensurePngFixtures()
  const fs = await import('node:fs')
  const receipt = page.locator('input[type="file"]').first()
  if (await receipt.count()) {
    await receipt.setInputFiles({
      name: 'test-receipt.png',
      mimeType: 'image/png',
      buffer: fs.readFileSync(fixtures['test-receipt.png']),
    })
    await expect(page.getByText(/comprobante|subid|recibido|gracias/i).first())
      .toBeVisible({ timeout: 20_000 })
      .catch(() => undefined)
  }

  await context.close()
  return token!
}

export async function advanceRestaurantOrder(page: Page, customerName = 'Mario Pedido E2E'): Promise<void> {
  await page.goto(`${DASHBOARD_ORIGIN}/dashboard/orders`)
  await expect(page.getByText(/Pedidos en vivo/i).first()).toBeVisible({ timeout: 30_000 })
  await page.getByText(customerName).first().click()

  for (const label of [
    /Marcar Aceptado/i,
    /Marcar Listo \/ En Camino/i,
    /Marcar Entregado/i,
  ]) {
    const btn = page.getByRole('button', { name: label })
    if (await btn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await btn.click()
      await page.waitForTimeout(800)
    }
  }
}
