import { expect, type Page, type Route, test } from '@playwright/test'

import type { Doctor } from '../../src/services/doctors'
import type { WorkCategory } from '../../src/services/workCategories'

/**
 * Clinic Settings (public): the price list (list, search, create / edit / delete work categories)
 * and the doctors section (create / edit / delete doctors). The API is a stateful fake in the browser.
 */

const category = (id: string, name: string, price: number): WorkCategory => ({
  id,
  name,
  price,
  isActive: true,
  createdAt: '2026-12-22T10:00:00.000Z',
  updatedAt: '2026-12-22T10:00:00.000Z',
})

const SEED = [
  category('w1', 'قلع ضرس عادي', 25),
  category('w2', 'رصة بيضاء comp', 30),
  category('w3', 'تلبيس ضرس سيراميك', 80),
]

async function mockWorkCategoriesApi(page: Page, initial: WorkCategory[]) {
  const rows = new Map(initial.map((c) => [c.id, c]))
  let seq = 0
  const nameTaken = (name: string, except?: string) =>
    [...rows.values()].some((c) => c.name === name && c.id !== except)
  const taken = (route: Route) =>
    route.fulfill({
      status: 409,
      json: {
        code: 'WORK_CATEGORY_NAME_TAKEN',
        message: 'A work category with this name already exists',
      },
    })

  await page.route(/\/api\/v1\/work-categories(\/[^/?]+)?(\?.*)?$/, async (route) => {
    const req = route.request()
    const id = new URL(req.url()).pathname.split('/work-categories/')[1]

    if (req.method() === 'GET') {
      const data = [...rows.values()].sort((a, b) => a.name.localeCompare(b.name))
      return route.fulfill({ json: { data, meta: { page: 1, limit: 100, total: data.length } } })
    }
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as { name: string; price: number }
      if (nameTaken(body.name)) return taken(route)
      const created = category(`new${++seq}`, body.name, body.price)
      rows.set(created.id, created)
      return route.fulfill({ status: 201, json: created })
    }
    if (req.method() === 'PATCH' && id) {
      const body = req.postDataJSON() as Partial<WorkCategory>
      if (body.name && nameTaken(body.name, id)) return taken(route)
      const updated = { ...rows.get(id)!, ...body }
      rows.set(id, updated)
      return route.fulfill({ json: updated })
    }
    if (req.method() === 'DELETE' && id) {
      if (id === 'w1') {
        return route.fulfill({
          status: 409,
          json: {
            code: 'WORK_CATEGORY_IN_USE',
            message: 'This work category is used by treatments and cannot be deleted',
          },
        })
      }
      rows.delete(id)
      return route.fulfill({ status: 204, body: '' })
    }
    return route.fallback()
  })

  return { rows }
}

const doctor = (id: string, name: string, phone: string | null = null): Doctor => ({
  id,
  name,
  phone,
  isActive: true,
  createdAt: '2026-12-22T10:00:00.000Z',
  updatedAt: '2026-12-22T10:00:00.000Z',
})

/** `upcoming`: appointments not started yet, per doctor id (deactivating must confirm them). */
async function mockDoctorsApi(
  page: Page,
  initial: Doctor[],
  upcoming: Record<string, number> = {},
) {
  const rows = new Map(initial.map((d) => [d.id, d]))
  const patches: Array<{ id: string; body: Record<string, unknown> }> = []
  let seq = 0

  await page.route(/\/api\/v1\/doctors(\/[^/?]+)?(\/upcoming)?(\?.*)?$/, async (route) => {
    const req = route.request()
    const [id, sub] = (new URL(req.url()).pathname.split('/doctors/')[1] ?? '').split('/')

    if (req.method() === 'GET' && id && sub === 'upcoming') {
      return route.fulfill({ json: { count: upcoming[id] ?? 0 } })
    }

    if (req.method() === 'GET') {
      const data = [...rows.values()].sort((a, b) => a.name.localeCompare(b.name))
      return route.fulfill({ json: { data, meta: { page: 1, limit: 100, total: data.length } } })
    }
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as { name: string; phone: string | null }
      const created = doctor(`new${++seq}`, body.name, body.phone)
      rows.set(created.id, created)
      return route.fulfill({ status: 201, json: created })
    }
    if (req.method() === 'PATCH' && id) {
      const { deleteUpcoming, ...body } = req.postDataJSON() as Partial<Doctor> & {
        deleteUpcoming?: boolean
      }
      patches.push({ id, body: { ...body, deleteUpcoming } })
      if (body.isActive === false && (upcoming[id] ?? 0) > 0 && !deleteUpcoming) {
        return route.fulfill({
          status: 409,
          json: { code: 'DOCTOR_HAS_UPCOMING', message: 'This doctor has upcoming appointments.' },
        })
      }
      if (deleteUpcoming) upcoming[id] = 0
      const updated = { ...rows.get(id)!, ...body }
      rows.set(id, updated)
      return route.fulfill({ json: updated })
    }
    if (req.method() === 'DELETE' && id) {
      if (id === 'd1') {
        return route.fulfill({
          status: 409,
          json: {
            code: 'DOCTOR_IN_USE',
            message: 'This doctor has appointments or treatments and cannot be deleted',
          },
        })
      }
      rows.delete(id)
      return route.fulfill({ status: 204, body: '' })
    }
    return route.fallback()
  })

  return { rows, patches }
}

async function openSettings(
  page: Page,
  initial: WorkCategory[] = SEED,
  doctors: Doctor[] = [],
  upcoming: Record<string, number> = {},
) {
  const api = await mockWorkCategoriesApi(page, initial)
  const doctorsApi = await mockDoctorsApi(page, doctors, upcoming)
  await page.goto('/clinic/settings?section=clinic')
  await expect(page.getByRole('heading', { name: 'Price list' })).toBeVisible()
  return { ...api, doctors: doctorsApi.rows, doctorPatches: doctorsApi.patches }
}

const settingsNav = (page: Page) => page.getByRole('navigation', { name: 'Settings sections' })

test.describe('clinic: settings groups', () => {
  test('opens on General; the side card switches groups and keeps them in the URL', async ({
    page,
  }) => {
    await mockWorkCategoriesApi(page, SEED)
    await mockDoctorsApi(page, [doctor('d1', 'Dr. Rami')])
    await page.goto('/clinic/settings')

    const nav = settingsNav(page)
    const links = nav.getByRole('link')
    await expect(links).toHaveCount(4)
    await expect(nav.getByRole('link', { name: /^General/ })).toHaveAttribute(
      'aria-current',
      'page',
    )
    const headings = page.getByRole('heading', { level: 2 })
    await expect(headings).toHaveText(['Language', 'Appearance'])
    // The card sits beside the content, at the start side.
    const navBox = await nav.boundingBox()
    const contentBox = await page.getByRole('region', { name: 'General' }).boundingBox()
    expect(navBox!.x + navBox!.width).toBeLessThanOrEqual(contentBox!.x)

    await nav.getByRole('link', { name: /^Price list & doctors/ }).click()
    await expect(page).toHaveURL(/\?section=clinic$/)
    await expect(headings).toHaveText(['Price list', 'Doctors'])
    await expect(doctorRows(page)).toHaveCount(1)

    await nav.getByRole('link', { name: /^Accounting/ }).click()
    await expect(headings).toHaveText(['Accounting'])
    await expect(nav.getByRole('link', { name: /^Accounting/ })).toHaveAttribute(
      'aria-current',
      'page',
    )

    await page.goBack()
    await expect(headings).toHaveText(['Price list', 'Doctors'])
  })

  test('an unknown section falls back to General', async ({ page }) => {
    await page.goto('/clinic/settings?section=nope')
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Language', 'Appearance'])
  })

  test('on a phone the groups are a scrollable row above the content', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto('/clinic/settings')
    const nav = settingsNav(page)
    await expect(nav.getByRole('link', { name: 'General', exact: true })).toBeVisible()
    const navBox = await nav.boundingBox()
    const contentBox = await page.getByRole('region', { name: 'General' }).boundingBox()
    expect(navBox!.y + navBox!.height).toBeLessThanOrEqual(contentBox!.y)
    // The page itself never scrolls sideways.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
  })
})

// The list is split across side-by-side tables inside one group.
const table = (page: Page) => page.getByRole('group', { name: 'Work categories' })
const bodyRows = (page: Page) => table(page).locator('tbody > tr')

test.describe('clinic: settings price list', () => {
  test('lists the work categories with their prices', async ({ page }) => {
    await openSettings(page)

    await expect(bodyRows(page)).toHaveCount(3)
    await expect(table(page).getByRole('row', { name: /تلبيس ضرس سيراميك/ })).toContainText('$80')
    await expect(page.getByText('3 work categories')).toBeVisible()
    // An Arabic name still has its column border on the table's end side (right, in English).
    const nameCell = bodyRows(page).first().locator('td').first()
    await expect(nameCell.locator('[dir="auto"]')).toHaveCSS('text-align', 'start')
    await expect(nameCell).toHaveCSS('border-right-width', '1px')
    await expect(nameCell).toHaveCSS('border-left-width', '0px')
  })

  test('filters by name', async ({ page }) => {
    await openSettings(page)

    await page.getByRole('searchbox', { name: 'Search work categories' }).fill('ضرس')
    await expect(bodyRows(page)).toHaveCount(2)
    await expect(page.getByText('2 of 3 work categories')).toBeVisible()

    await page.getByRole('searchbox', { name: 'Search work categories' }).fill('zzz')
    await expect(page.getByText('No work category matches')).toBeVisible()
  })

  test('splits a long list into two side-by-side tables that fit their content', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    const many = Array.from({ length: 7 }, (_, i) => category(`m${i}`, `Work ${i + 1}`, 10 + i))
    await openSettings(page, many)

    const tables = table(page).getByRole('table')
    await expect(tables).toHaveCount(2)
    // Columns read top-to-bottom: 4 + 3, still in name order.
    await expect(tables.nth(0).locator('tbody > tr')).toHaveCount(4)
    await expect(tables.nth(1).locator('tbody > tr').last()).toContainText('Work 7')

    const [first, second] = await Promise.all([
      tables.nth(0).boundingBox(),
      tables.nth(1).boundingBox(),
    ])
    expect(first && second && second.x > first.x && second.y === first.y).toBe(true)
    // No table is wider than its box (nothing cut off or scrolling sideways).
    const containers = table(page).locator('[data-slot="table-container"]')
    await expect(containers).toHaveCount(2)
    for (const box of await containers.all()) {
      expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    }
  })

  test('shows an empty state', async ({ page }) => {
    await openSettings(page, [])
    await expect(page.getByText('No work categories yet.')).toBeVisible()
  })

  test('creates a work category, validating the form first', async ({ page }) => {
    const api = await openSettings(page)

    await page.getByRole('button', { name: 'New work category' }).click()
    const dialog = page.getByRole('dialog', { name: 'New work category' })
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog.getByText('Name is required')).toBeVisible()
    await expect(dialog.getByText('Price is required')).toBeVisible()

    await dialog.getByLabel('Name').fill('Whitening')
    await dialog.getByLabel('Price (USD)').fill('12.345')
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog.getByText('Enter an amount like 25 or 25.50')).toBeVisible()

    await dialog.getByLabel('Price (USD)').fill('120.5')
    await dialog.getByRole('button', { name: 'Create' }).click()

    await expect(dialog).toBeHidden()
    await expect(bodyRows(page)).toHaveCount(4)
    await expect(table(page).getByRole('row', { name: /Whitening/ })).toContainText('$120.50')
    expect([...api.rows.values()].find((c) => c.name === 'Whitening')?.price).toBe(120.5)
  })

  test('refuses a duplicate name and keeps the dialog open', async ({ page }) => {
    await openSettings(page)

    await page.getByRole('button', { name: 'New work category' }).click()
    const dialog = page.getByRole('dialog', { name: 'New work category' })
    await dialog.getByLabel('Name').fill('قلع ضرس عادي')
    await dialog.getByLabel('Price (USD)').fill('30')
    await dialog.getByRole('button', { name: 'Create' }).click()

    await expect(page.getByText('already exists')).toBeVisible()
    await expect(dialog).toBeVisible()
  })

  test('edits the price of a work category', async ({ page }) => {
    const api = await openSettings(page)

    await page.getByRole('button', { name: 'Edit رصة بيضاء comp' }).click()
    const dialog = page.getByRole('dialog', { name: 'Edit work category' })
    await expect(dialog.getByLabel('Name')).toHaveValue('رصة بيضاء comp')
    await expect(dialog.getByLabel('Price (USD)')).toHaveValue('30')
    await dialog.getByLabel('Price (USD)').fill('35')
    await dialog.getByRole('button', { name: 'Save' }).click()

    await expect(dialog).toBeHidden()
    await expect(table(page).getByRole('row', { name: /رصة بيضاء comp/ })).toContainText('$35')
    expect(api.rows.get('w2')?.price).toBe(35)
  })

  test('deletes a work category, and keeps one that treatments use', async ({ page }) => {
    await openSettings(page)

    await page.getByRole('button', { name: 'Edit قلع ضرس عادي' }).click()
    let dialog = page.getByRole('dialog', { name: 'Edit work category' })
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await dialog.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(page.getByText('cannot be deleted')).toBeVisible()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(bodyRows(page)).toHaveCount(3)

    await page.getByRole('button', { name: 'Edit تلبيس ضرس سيراميك' }).click()
    dialog = page.getByRole('dialog', { name: 'Edit work category' })
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await dialog.getByRole('button', { name: 'Confirm delete' }).click()

    await expect(dialog).toBeHidden()
    await expect(bodyRows(page)).toHaveCount(2)
    await expect(table(page)).not.toContainText('تلبيس')
  })
})

const doctorRows = (page: Page) =>
  page.getByRole('group', { name: 'Doctors' }).locator('tbody > tr')

test.describe('clinic: settings doctors', () => {
  test('sits under the price list and lists the doctors', async ({ page }) => {
    await openSettings(page, SEED, [
      doctor('d1', 'Dr. Rami', '0599 111 222'),
      doctor('d2', 'Dr. Lina'),
    ])

    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Price list', 'Doctors'])
    await expect(doctorRows(page)).toHaveCount(2)
    await expect(doctorRows(page).first()).toContainText('Dr. Lina')
    await expect(page.getByRole('row', { name: /Dr. Rami/ })).toContainText('0599 111 222')
  })

  test('shows an empty state', async ({ page }) => {
    await openSettings(page)
    await expect(page.getByText('No doctors yet.')).toBeVisible()
  })

  test('creates a doctor', async ({ page }) => {
    const api = await openSettings(page, SEED, [doctor('d1', 'Dr. Rami')])

    await page.getByRole('button', { name: 'New doctor' }).click()
    const dialog = page.getByRole('dialog', { name: 'New doctor' })
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog.getByText('Name is required')).toBeVisible()

    await dialog.getByLabel('Name').fill('Dr. Hana')
    await dialog.getByLabel('Phone (optional)').fill('0598 000 111')
    await dialog.getByRole('button', { name: 'Create' }).click()

    await expect(dialog).toBeHidden()
    await expect(doctorRows(page)).toHaveCount(2)
    await expect(doctorRows(page).first()).toContainText('Dr. Hana')
    expect([...api.doctors.values()].map((d) => d.phone)).toContain('0598 000 111')
  })

  test('edits a doctor', async ({ page }) => {
    await openSettings(page, SEED, [doctor('d1', 'Dr. Rami', '0599 111 222')])

    await page.getByRole('button', { name: 'Edit Dr. Rami' }).click()
    const dialog = page.getByRole('dialog', { name: 'Edit doctor' })
    await expect(dialog.getByLabel('Name')).toHaveValue('Dr. Rami')
    await dialog.getByLabel('Name').fill('Dr. Rami Khoury')
    await dialog.getByLabel('Phone (optional)').fill('')
    await dialog.getByRole('button', { name: 'Save' }).click()

    await expect(dialog).toBeHidden()
    await expect(doctorRows(page).first()).toContainText('Dr. Rami Khoury')
    await expect(doctorRows(page).first()).not.toContainText('0599')
  })

  test('deletes a doctor, and keeps one that has appointments', async ({ page }) => {
    await openSettings(page, SEED, [doctor('d1', 'Dr. Rami'), doctor('d2', 'Dr. Lina')])

    await page.getByRole('button', { name: 'Edit Dr. Rami' }).click()
    let dialog = page.getByRole('dialog', { name: 'Edit doctor' })
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await dialog.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(page.getByText('cannot be deleted')).toBeVisible()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(doctorRows(page)).toHaveCount(2)

    await page.getByRole('button', { name: 'Edit Dr. Lina' }).click()
    dialog = page.getByRole('dialog', { name: 'Edit doctor' })
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await dialog.getByRole('button', { name: 'Confirm delete' }).click()

    await expect(dialog).toBeHidden()
    await expect(doctorRows(page)).toHaveCount(1)
    await expect(doctorRows(page).first()).toContainText('Dr. Rami')
  })
})

test.describe('clinic: settings active switch', () => {
  test('deactivates and reactivates a doctor and a work category', async ({ page }) => {
    const api = await openSettings(page, SEED, [doctor('d1', 'Dr. Rami'), doctor('d2', 'Dr. Lina')])

    const rami = page.getByRole('switch', { name: 'Dr. Rami is active' })
    await expect(rami).toBeChecked()
    await rami.click()
    await expect(rami).not.toBeChecked()
    await expect(page.getByRole('row', { name: /Dr. Rami/ })).toHaveAttribute('data-inactive', '')
    expect(api.doctors.get('d1')?.isActive).toBe(false)
    // Its details are kept as they were.
    expect(api.doctors.get('d1')?.name).toBe('Dr. Rami')
    await rami.click()
    await expect(rami).toBeChecked()
    expect(api.doctors.get('d1')?.isActive).toBe(true)

    const category = page.getByRole('switch', { name: 'قلع ضرس عادي is active' })
    await category.click()
    await expect(category).not.toBeChecked()
    expect(api.rows.get('w1')).toMatchObject({ isActive: false, price: 25 })
  })
})

test.describe('clinic: settings deactivating a doctor with upcoming appointments', () => {
  test('warns with the count; cancel keeps them, confirm deletes them', async ({ page }) => {
    const api = await openSettings(page, SEED, [doctor('d1', 'Dr. Rami')], { d1: 3 })
    const rami = page.getByRole('switch', { name: 'Dr. Rami is active' })

    await rami.click()
    const warning = page.getByRole('alertdialog', { name: 'Deactivate Dr. Rami?' })
    await expect(warning).toContainText('3 upcoming appointments')
    await warning.getByRole('button', { name: 'Cancel' }).click()
    await expect(warning).toBeHidden()
    await expect(rami).toBeChecked()
    expect(api.doctorPatches).toEqual([])

    await rami.click()
    await warning.getByRole('button', { name: 'Deactivate and delete them' }).click()
    await expect(warning).toBeHidden()
    await expect(rami).not.toBeChecked()
    expect(api.doctorPatches).toEqual([
      { id: 'd1', body: { isActive: false, deleteUpcoming: true } },
    ])
  })
})

test.describe('clinic: settings sections', () => {
  const bodyOf = async (page: Page, toggle: ReturnType<Page['getByRole']>) =>
    page.locator(`[id="${await toggle.getAttribute('aria-controls')}"]`)

  test('each section folds away smoothly and remembers it', async ({ page }) => {
    await openSettings(page, SEED, [doctor('d1', 'Dr. Rami')])

    const priceToggle = page.getByRole('button', { name: 'Price list' })
    const doctorsToggle = page.getByRole('button', { name: 'Doctors' })
    await expect(priceToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(doctorsToggle).toHaveAttribute('aria-expanded', 'true')

    await priceToggle.click()
    await expect(priceToggle).toHaveAttribute('aria-expanded', 'false')
    const priceBody = await bodyOf(page, priceToggle)
    await expect(priceBody).toHaveAttribute('inert', '')
    await expect.poll(async () => (await priceBody.boundingBox())?.height ?? 0).toBeLessThan(1)
    // The other section is untouched, and the closed one's buttons are out of reach.
    await expect(page.getByRole('button', { name: 'Edit Dr. Rami' })).toBeVisible()
    await page.getByRole('button', { name: 'New work category' }).focus()
    await page.keyboard.press('Tab')
    await expect(doctorsToggle).toBeFocused()

    await page.reload()
    await expect(priceToggle).toHaveAttribute('aria-expanded', 'false')

    await priceToggle.click()
    await expect(priceToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('button', { name: 'Edit رصة بيضاء comp' })).toBeVisible()
  })
})

test.describe('clinic: settings appearance', () => {
  const html = (page: Page) => page.locator('html')
  const background = (page: Page) =>
    page.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor)

  test('soft dark by default; a chosen theme recolours the app and is remembered', async ({
    page,
  }) => {
    await openSettings(page, SEED, [doctor('d1', 'Dr. Rami')])
    await settingsNav(page)
      .getByRole('link', { name: /^General/ })
      .click()

    const themes = page.getByRole('radiogroup', { name: 'Colour theme' })
    await expect(html(page)).toHaveAttribute('data-theme', 'soft-dark')
    await expect(themes.getByRole('radio', { name: /Soft dark/ })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(await background(page)).toBe('rgb(24, 26, 31)')

    await themes.getByRole('radio', { name: /Warm light/ }).click()
    await expect(html(page)).toHaveAttribute('data-theme', 'warm-light')
    await expect.poll(() => background(page)).toBe('rgb(248, 247, 244)')

    await page.reload()
    await expect(html(page)).toHaveAttribute('data-theme', 'warm-light')
    await expect(themes.getByRole('radio', { name: /Warm light/ })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    await themes.getByRole('radio', { name: /Pure black/ }).click()
    await expect(html(page)).toHaveAttribute('data-theme', 'pure-black')
    await expect.poll(() => background(page)).toBe('rgb(0, 0, 0)')
  })
})
