import { expect, type Page, type Route, test } from '@playwright/test'

import type { AppointmentStatus } from '../../src/services/appointments'
import type { Doctor, DoctorsMonthStats, DoctorWorkStats } from '../../src/services/doctors'

/**
 * Clinic Analytics (public, read-only): a monthly status chart per doctor. Doctors are managed in
 * Settings (`settings.spec.ts`).
 * The API is a stateful fake in the browser; the clock is fixed to Tue 2026-12-22.
 */

const NOW = new Date(2026, 11, 22, 10, 0)

const doctor = (id: string, name: string, phone: string | null = null): Doctor => ({
  id,
  name,
  phone,
  isActive: true,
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

  // Dr. Rami's works of December 2026; nothing for anyone else.
  await page.route(/\/api\/v1\/doctors\/[^/]+\/work-stats\?/, (route) => {
    const url = new URL(route.request().url())
    const doctorId = url.pathname.split('/').at(-2) ?? ''
    const month = url.searchParams.get('month') ?? ''
    const body: DoctorWorkStats = {
      doctorId,
      month,
      data:
        doctorId === 'd1' && month === '2026-12'
          ? [
              { workCategoryId: 'c1', name: 'Filling', quantity: 100, works: 40 },
              { workCategoryId: 'c2', name: 'Cleaning', quantity: 12, works: 12 },
            ]
          : [],
    }
    return route.fulfill({ json: body })
  })

  // Months requested, consecutive repeats collapsed (dev StrictMode runs effects twice).
  const monthsRequested = () => statsMonths.filter((m, i) => m !== statsMonths[i - 1])
  return { rows, monthsRequested }
}

async function openAnalytics(page: Page, initial: Doctor[]) {
  await page.clock.setFixedTime(NOW)
  const api = await mockDoctorsApi(page, initial)
  await page.goto('/clinic/analytics')
  await expect(page.getByRole('heading', { level: 1, name: 'Analytics' })).toBeVisible()
  return api
}

const legend = (page: Page) => page.getByRole('list', { name: 'Legend' })
const doctorPicker = (page: Page) => page.getByRole('combobox', { name: 'Doctor' })

async function pickDoctor(page: Page, name: string) {
  await doctorPicker(page).click()
  await page.getByRole('option', { name }).click()
}

test.describe('clinic: analytics', () => {
  test('opens from the bottom navbar', async ({ page }) => {
    await page.clock.setFixedTime(NOW)
    await mockDoctorsApi(page, [])
    await page.goto('/clinic/appointments')

    await page
      .getByRole('navigation', { name: 'Clinic' })
      .getByRole('link', { name: 'Analytics' })
      .click()

    await expect(page).toHaveURL(/\/clinic\/analytics$/)
    await expect(page.getByText('No doctors yet.')).toBeVisible()
  })

  test('shows the chart of the doctor picked in the dropdown', async ({ page }) => {
    const api = await openAnalytics(page, [
      doctor('d1', 'Dr. Rami', '0599 111 222'),
      doctor('d2', 'Dr. Lina'),
    ])

    await expect(page.getByRole('heading', { name: 'December 2026' })).toBeVisible()
    expect(api.monthsRequested()).toEqual(['2026-12'])

    // One chart: the first doctor alphabetically, who has nothing this month.
    await expect(legend(page)).toHaveCount(1)
    await expect(doctorPicker(page)).toContainText('Doctor: Dr. Lina')
    await expect(page.locator('[data-slot="card-title"]', { hasText: 'Dr. Lina' })).toBeVisible()
    await expect(legend(page)).toContainText('Completed0')

    await pickDoctor(page, 'Dr. Rami')
    await expect(page.locator('[data-slot="card-title"]', { hasText: 'Dr. Rami' })).toBeVisible()
    await expect(legend(page)).toContainText('Pending2')
    await expect(legend(page)).toContainText('Completed5')
    await expect(legend(page)).toContainText('Missed1')
    await expect(legend(page)).toContainText('Cancelled0')
    // Switching doctor reuses the month's stats — no new request.
    expect(api.monthsRequested()).toEqual(['2026-12'])

    // Keyboard crosshair: day 10 shows its counts in the tooltip.
    const plot = page.getByRole('group')
    await plot.focus()
    for (let i = 1; i < 10; i++) await plot.press('ArrowRight')
    const tooltip = page.locator('[role="status"]', { hasText: 'Dec 10' })
    await expect(tooltip).toContainText('Thu, Dec 10')
    await expect(tooltip).toContainText('4Completed')
    await expect(tooltip).toContainText('1Missed')
  })

  test('moves between months, keeping the picked doctor', async ({ page }) => {
    const api = await openAnalytics(page, [doctor('d1', 'Dr. Rami'), doctor('d2', 'Dr. Lina')])
    await pickDoctor(page, 'Dr. Rami')
    await expect(legend(page)).toContainText('Completed5')

    await page.getByRole('button', { name: 'Previous month' }).click()
    await expect(page.getByRole('heading', { name: 'November 2026' })).toBeVisible()
    await expect(doctorPicker(page)).toContainText('Dr. Rami')
    await expect(legend(page)).toContainText('Completed0')

    await page.getByRole('button', { name: 'This month' }).click()
    await expect(page.getByRole('heading', { name: 'December 2026' })).toBeVisible()
    expect(api.monthsRequested()).toEqual(['2026-12', '2026-11', '2026-12'])
  })

  test('shows a stat card per work category the doctor did in the month', async ({ page }) => {
    await openAnalytics(page, [doctor('d1', 'Dr. Rami'), doctor('d2', 'Dr. Lina')])
    const section = page.getByRole('region', { name: 'Works by category' })

    // Dr. Lina (picked first) has no works this month.
    await expect(section).toContainText('No works by this doctor this month.')

    await pickDoctor(page, 'Dr. Rami')
    const cards = section.getByRole('list', { name: 'Works by category' }).getByRole('listitem')
    await expect(cards).toHaveCount(2)
    await expect(cards.first()).toContainText('Filling')
    await expect(cards.first()).toContainText('100')
    await expect(cards.first()).toContainText('Works: 40')
    await expect(cards.nth(1)).toContainText('Cleaning')
    await expect(section).toContainText('Total: 112')

    await page.getByRole('button', { name: 'Previous month' }).click()
    await expect(section).toContainText('No works by this doctor this month.')
  })

  test('is read-only: doctors are managed in Settings', async ({ page }) => {
    await openAnalytics(page, [doctor('d1', 'Dr. Rami')])

    await expect(page.getByRole('button', { name: 'New doctor' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Edit Dr. Rami' })).toHaveCount(0)
  })
})
