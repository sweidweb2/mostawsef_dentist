import { expect, type Page, type Route, test } from '@playwright/test'

import type { WorkCategory } from '../../src/services/workCategories'

/**
 * Clinic Settings (public): the price list — list, search, create / edit / delete work categories.
 * The API is a stateful fake in the browser.
 */

const category = (id: string, name: string, price: number): WorkCategory => ({
  id,
  name,
  price,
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

async function openSettings(page: Page, initial: WorkCategory[] = SEED) {
  const api = await mockWorkCategoriesApi(page, initial)
  await page.goto('/clinic/settings')
  await expect(page.getByRole('heading', { name: 'Price list' })).toBeVisible()
  return api
}

// The list is split across side-by-side tables inside one group.
const table = (page: Page) => page.getByRole('group', { name: 'Work categories' })
const bodyRows = (page: Page) => table(page).locator('tbody > tr')

test.describe('clinic: settings price list', () => {
  test('lists the work categories with their prices', async ({ page }) => {
    await openSettings(page)

    await expect(bodyRows(page)).toHaveCount(3)
    await expect(table(page).getByRole('row', { name: /تلبيس ضرس سيراميك/ })).toContainText('$80')
    await expect(page.getByText('3 work categories')).toBeVisible()
  })

  test('filters by name', async ({ page }) => {
    await openSettings(page)

    await page.getByRole('searchbox', { name: 'Search work categories' }).fill('ضرس')
    await expect(bodyRows(page)).toHaveCount(2)
    await expect(page.getByText('2 of 3 work categories')).toBeVisible()

    await page.getByRole('searchbox', { name: 'Search work categories' }).fill('zzz')
    await expect(page.getByText('No work category matches')).toBeVisible()
  })

  test('splits a long list into three side-by-side tables', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    const many = Array.from({ length: 7 }, (_, i) => category(`m${i}`, `Work ${i + 1}`, 10 + i))
    await openSettings(page, many)

    const tables = table(page).getByRole('table')
    await expect(tables).toHaveCount(3)
    // Columns read top-to-bottom: 3 + 3 + 1, still in name order.
    await expect(tables.nth(0).locator('tbody > tr')).toHaveCount(3)
    await expect(tables.nth(2).locator('tbody > tr')).toHaveText([/Work 7/])

    const [first, second] = await Promise.all([
      tables.nth(0).boundingBox(),
      tables.nth(1).boundingBox(),
    ])
    expect(first && second && second.x > first.x && second.y === first.y).toBe(true)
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
