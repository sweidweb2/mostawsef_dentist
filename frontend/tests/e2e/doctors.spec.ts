import { expect, type Page, type Route, test } from '@playwright/test'

import type { AppointmentStatus } from '../../src/services/appointments'
import type { Doctor, DoctorsMonthStats } from '../../src/services/doctors'

/**
 * Doctors page (clinic, public): cards row + create / edit / delete + monthly status charts.
 * The API is a stateful fake in the browser; the clock is fixed to Tue 2026-12-22.
 */

const NOW = new Date(2026, 11, 22, 10, 0)

const doctor = (id: string, name: string, phone: string | null = null): Doctor => ({
  id,
  name,
  phone,
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
})

function series(days: number, at: Record<number, number> = {}) {
  return Array.from({ length: days }, (_, i) => at[i + 1] ?? 0)
}

async function mockDoctorsApi(page: Page, initial: Doctor[]) {
  const rows = new Map(initial.map((d) => [d.id, d]))
  const statsMonths: string[] = []
  let seq = 0

  await page.route(/\/api\/v1\/doctors(\/[^/?]+)?(\?.*)?$/, async (route: Route) => {
    const req = route.request()
    const id = new URL(req.url()).pathname.split('/doctors/')[1]
    const sorted = () => [...rows.values()].sort((a, b) => a.name.localeCompare(b.name))

    if (req.method() === 'GET') {
      const data = sorted()
      return route.fulfill({ json: { data, meta: { page: 1, limit: 100, total: data.length } } })
    }
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as { name: string; phone: string | null }
      const created = doctor(`new${++seq}`, body.name, body.phone)
      rows.set(created.id, created)
      return route.fulfill({ status: 201, json: created })
    }
    if (req.method() === 'PATCH' && id) {
      const updated = { ...rows.get(id)!, ...(req.postDataJSON() as Partial<Doctor>) }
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

  // Registered last so it wins over the generic route (Playwright tries the newest first).
  await page.route(/\/api\/v1\/doctors\/stats\?/, (route) => {
    const month = new URL(route.request().url()).searchParams.get('month') ?? ''
    statsMonths.push(month)
    const days = month === '2026-11' ? 30 : 31
    const counts: Record<AppointmentStatus, number[]> = {
      PENDING: series(days, { 23: 2 }),
      COMPLETED: series(days, { 3: 1, 10: 4 }),
      CANCELLED: series(days),
      MISSED: series(days, { 10: 1 }),
    }
    const body: DoctorsMonthStats = {
      month,
      daysInMonth: days,
      data: month === '2026-12' ? [{ doctorId: 'd1', counts }] : [],
    }
    return route.fulfill({ json: body })
  })

  // Months requested, consecutive repeats collapsed (dev StrictMode runs effects twice).
  const monthsRequested = () => statsMonths.filter((m, i) => m !== statsMonths[i - 1])
  return { rows, monthsRequested }
}

async function openDoctors(page: Page, initial: Doctor[]) {
  await page.clock.setFixedTime(NOW)
  const api = await mockDoctorsApi(page, initial)
  await page.goto('/clinic/doctors')
  await expect(page.getByRole('heading', { name: 'Doctors' })).toBeVisible()
  return api
}

// Direct children only — each chart also holds a legend list.
const cards = (page: Page) => page.getByRole('list', { name: 'Doctors' }).locator('> li')
const charts = (page: Page) =>
  page.getByRole('list', { name: 'Appointments per doctor' }).locator('> li')

test.describe('clinic: doctors', () => {
  test('opens from the bottom navbar', async ({ page }) => {
    await page.clock.setFixedTime(NOW)
    await mockDoctorsApi(page, [])
    await page.goto('/clinic/appointments')

    await page
      .getByRole('navigation', { name: 'Clinic' })
      .getByRole('link', { name: 'Doctors' })
      .click()

    await expect(page).toHaveURL(/\/clinic\/doctors$/)
    await expect(page.getByText('No doctors yet.')).toBeVisible()
  })

  test('shows a card and a monthly chart per doctor', async ({ page }) => {
    const api = await openDoctors(page, [
      doctor('d1', 'Dr. Rami', '0599 111 222'),
      doctor('d2', 'Dr. Lina'),
    ])

    await expect(cards(page)).toHaveCount(2)
    await expect(cards(page).first()).toContainText('Dr. Lina')
    await expect(cards(page).nth(1)).toContainText('0599 111 222')
    await expect(page.getByRole('button', { name: 'Edit Dr. Rami' })).toBeVisible()

    await expect(page.getByRole('heading', { name: 'December 2026' })).toBeVisible()
    expect(api.monthsRequested()).toEqual(['2026-12'])
    await expect(charts(page)).toHaveCount(2)

    // Legend totals for the month (Dr. Rami is second, alphabetically).
    const rami = charts(page).nth(1)
    const legend = rami.getByRole('list', { name: 'Legend' })
    await expect(legend).toContainText('Pending2')
    await expect(legend).toContainText('Completed5')
    await expect(legend).toContainText('Missed1')
    await expect(legend).toContainText('Cancelled0')

    // Keyboard crosshair: day 10 shows its counts in the tooltip.
    const plot = rami.getByRole('group')
    await plot.focus()
    for (let i = 1; i < 10; i++) await plot.press('ArrowRight')
    const tooltip = rami.getByRole('status')
    await expect(tooltip).toContainText('Thu, Dec 10')
    await expect(tooltip).toContainText('4Completed')
    await expect(tooltip).toContainText('1Missed')
  })

  test('moves between months', async ({ page }) => {
    const api = await openDoctors(page, [doctor('d1', 'Dr. Rami')])

    await page.getByRole('button', { name: 'Previous month' }).click()
    await expect(page.getByRole('heading', { name: 'November 2026' })).toBeVisible()
    await expect(charts(page).first().getByRole('list', { name: 'Legend' })).toContainText(
      'Completed0',
    )

    await page.getByRole('button', { name: 'This month' }).click()
    await expect(page.getByRole('heading', { name: 'December 2026' })).toBeVisible()
    expect(api.monthsRequested()).toEqual(['2026-12', '2026-11', '2026-12'])
  })

  test('creates a doctor', async ({ page }) => {
    const api = await openDoctors(page, [doctor('d1', 'Dr. Rami')])

    await page.getByRole('button', { name: 'New doctor' }).click()
    const dialog = page.getByRole('dialog', { name: 'New doctor' })
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog.getByText('Name is required')).toBeVisible()

    await dialog.getByLabel('Name').fill('Dr. Hana')
    await dialog.getByLabel('Phone (optional)').fill('0598 000 111')
    await dialog.getByRole('button', { name: 'Create' }).click()

    await expect(dialog).toBeHidden()
    await expect(cards(page)).toHaveCount(2)
    await expect(cards(page).first()).toContainText('Dr. Hana')
    await expect(charts(page)).toHaveCount(2)
    expect([...api.rows.values()].map((d) => d.phone)).toContain('0598 000 111')
  })

  test('edits a doctor from the card', async ({ page }) => {
    await openDoctors(page, [doctor('d1', 'Dr. Rami', '0599 111 222')])

    await page.getByRole('button', { name: 'Edit Dr. Rami' }).click()
    const dialog = page.getByRole('dialog', { name: 'Edit doctor' })
    await expect(dialog.getByLabel('Name')).toHaveValue('Dr. Rami')
    await dialog.getByLabel('Name').fill('Dr. Rami Khoury')
    await dialog.getByLabel('Phone (optional)').fill('')
    await dialog.getByRole('button', { name: 'Save' }).click()

    await expect(dialog).toBeHidden()
    await expect(cards(page).first()).toHaveText('Dr. Rami Khoury')
  })

  test('deletes a doctor, and keeps one that has appointments', async ({ page }) => {
    await openDoctors(page, [doctor('d1', 'Dr. Rami'), doctor('d2', 'Dr. Lina')])

    // Referenced doctor: the API refuses, the dialog stays open with the reason.
    await page.getByRole('button', { name: 'Edit Dr. Rami' }).click()
    let dialog = page.getByRole('dialog', { name: 'Edit doctor' })
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await dialog.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(page.getByText('cannot be deleted')).toBeVisible()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(cards(page)).toHaveCount(2)

    await page.getByRole('button', { name: 'Edit Dr. Lina' }).click()
    dialog = page.getByRole('dialog', { name: 'Edit doctor' })
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await dialog.getByRole('button', { name: 'Confirm delete' }).click()

    await expect(dialog).toBeHidden()
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page).first()).toContainText('Dr. Rami')
  })
})
