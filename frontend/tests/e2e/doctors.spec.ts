import { expect, type Page, type Route, test } from '@playwright/test'

import type { AppointmentStatus } from '../../src/services/appointments'
import type { Doctor, DoctorsMonthStats } from '../../src/services/doctors'

/**
 * Doctors page (clinic, public, read-only): cards row + monthly status charts. CRUD lives in
 * Settings (`settings.spec.ts`).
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

  await page.route(/\/api\/v1\/doctors(\/[^/?]+)?(\?.*)?$/, async (route: Route) => {
    const req = route.request()
    const sorted = () => [...rows.values()].sort((a, b) => a.name.localeCompare(b.name))

    if (req.method() === 'GET') {
      const data = sorted()
      return route.fulfill({ json: { data, meta: { page: 1, limit: 100, total: data.length } } })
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

  test('is read-only: doctors are managed in Settings', async ({ page }) => {
    await openDoctors(page, [doctor('d1', 'Dr. Rami')])

    await expect(page.getByRole('button', { name: 'New doctor' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Edit Dr. Rami' })).toHaveCount(0)

    await page.getByRole('link', { name: 'Manage doctors' }).click()
    await expect(page).toHaveURL(/\/clinic\/settings$/)
  })
})
