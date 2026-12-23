import { expect, type Page, test } from '@playwright/test'

import type {
  AccountingPeriod,
  AccountingSummary,
  AccountingWorkRow,
} from '../../../shared/src/accounting'
import { balanceOf, type Work } from '../../../shared/src/works'

/**
 * Clinic accounting: the current year by day or by month, and one day/month in detail with its
 * works (expandable to their items and payments). The API is faked; the clock is fixed to
 * Tue 2026-12-22 10:00.
 */

const NOW = new Date(2026, 11, 22, 10, 0)

const totals = (received: number, refunded: number, count: number) => ({
  received,
  refunded,
  net: received - refunded,
  count,
})

const SUMMARY: Record<'day' | 'month', AccountingSummary> = {
  day: {
    year: 2026,
    group: 'day',
    totals: totals(380, 20, 4),
    buckets: [
      { key: '2026-11-03', ...totals(100, 0, 1) },
      { key: '2026-12-21', ...totals(0, 20, 1) },
      { key: '2026-12-22', ...totals(280, 0, 2) },
    ],
  },
  month: {
    year: 2026,
    group: 'month',
    totals: totals(380, 20, 4),
    buckets: [
      { key: '2026-11', ...totals(100, 0, 1) },
      { key: '2026-12', ...totals(280, 20, 3) },
    ],
  },
}

const work: Work = {
  id: 'w1',
  total: 330,
  paid: 280,
  remaining: 50,
  balance: balanceOf(50),
  patientId: 'p1',
  doctorId: 'd1',
  patient: { id: 'p1', fullName: 'Lina Haddad', fileNumber: 'F-001' },
  doctor: { id: 'd1', name: 'Dr. Sami' },
  items: [
    {
      id: 'i1',
      workCategoryId: 'c1',
      workCategory: { id: 'c1', name: 'Filling' },
      price: 100,
      quantity: 3,
      amount: 300,
    },
    {
      id: 'i2',
      workCategoryId: 'c2',
      workCategory: { id: 'c2', name: 'Cleaning' },
      price: 30,
      quantity: 1,
      amount: 30,
    },
  ],
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
}

const row: AccountingWorkRow = {
  ...totals(280, 0, 2),
  work,
  payments: [
    {
      id: 'pay1',
      workId: 'w1',
      type: 'PAYMENT',
      amount: 200,
      paidAt: '2026-12-22',
      notes: 'cash',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'pay2',
      workId: 'w1',
      type: 'PAYMENT',
      amount: 80,
      paidAt: '2026-12-22',
      notes: null,
      createdAt: '',
      updatedAt: '',
    },
  ],
}

async function mockAccountingApi(page: Page) {
  const periods: string[] = []
  await page.route(/\/api\/v1\/accounting\/summary\?/, (route) => {
    const group = new URL(route.request().url()).searchParams.get('group') as 'day' | 'month'
    return route.fulfill({ json: SUMMARY[group] })
  })
  await page.route(/\/api\/v1\/accounting\/period\?/, (route) => {
    const period = new URL(route.request().url()).searchParams.get('period')!
    periods.push(period)
    const body: AccountingPeriod = {
      from: period.length === 10 ? period : `${period}-01`,
      to: '',
      totals: { ...totals(280, 0, 2), works: 1 },
      rows: { data: [row], meta: { page: 1, limit: 20, total: 1 } },
    }
    return route.fulfill({ json: body })
  })
  return { periods }
}

async function openAccounting(page: Page, query = '') {
  await page.clock.setFixedTime(NOW)
  await page.goto(`/clinic/accounting${query}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Accounting' })).toBeVisible()
}

const card = (page: Page, key: string) => page.locator(`[data-period="${key}"]`)

test.describe('clinic: accounting', () => {
  test('day view: the month of today as day cards; the year is locked', async ({ page }) => {
    await mockAccountingApi(page)
    await openAccounting(page)

    const year = page.getByRole('group', { name: 'Year' })
    await expect(year).toContainText('2026')
    await expect(year.getByRole('button', { name: 'Previous year' })).toBeDisabled()
    await expect(year.getByRole('button', { name: 'Next year' })).toBeDisabled()
    await expect(page.getByRole('tab', { name: 'Days' })).toHaveAttribute('aria-selected', 'true')

    await expect(page.getByRole('heading', { name: 'December 2026' })).toBeVisible()
    await expect(page.locator('[data-period^="2026-12-"]')).toHaveCount(31)
    await expect(card(page, '2026-12-22')).toContainText('Tuesday')
    await expect(card(page, '2026-12-22')).toContainText('22')
    await expect(card(page, '2026-12-22')).toContainText('Today')
    await expect(card(page, '2026-12-22')).toContainText('$280')
    await expect(card(page, '2026-12-21')).toContainText('-$20')
    await expect(card(page, '2026-12-20')).toContainText('No payments')
    // Tomorrow can't have payments yet: not a link.
    await expect(card(page, '2026-12-23')).toContainText('Not yet')
    await expect(card(page, '2026-12-23').getByRole('link')).toHaveCount(0)
    // The year's totals.
    await expect(page.locator('[data-stat="net"]')).toContainText('Net')
    await expect(page.locator('[data-stat="net"]')).toContainText('$360')
    await expect(page.locator('[data-stat="received"]')).toContainText('$380')
    await expect(page.locator('[data-stat="refunded"]')).toContainText('$20')

    // Last month; December is the last month of the year.
    await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled()
    await page.getByRole('button', { name: 'Previous month' }).click()
    await expect(page.getByRole('heading', { name: 'November 2026' })).toBeVisible()
    await expect(page.locator('[data-period^="2026-11-"]')).toHaveCount(30)
    await expect(card(page, '2026-11-03')).toContainText('$100')
    await expect(page).toHaveURL(/month=2026-11/)
  })

  test('month view: the 12 months with their money', async ({ page }) => {
    await mockAccountingApi(page)
    await openAccounting(page)
    await page.getByRole('tab', { name: 'Months' }).click()

    await expect(page).toHaveURL(/view=month/)
    await expect(page.locator('[data-period^="2026-"]')).toHaveCount(12)
    await expect(card(page, '2026-01')).toContainText('January')
    await expect(card(page, '2026-01')).toContainText('No payments')
    await expect(card(page, '2026-12')).toContainText('$260')
    await expect(card(page, '2026-12')).toContainText('Payments: 3')

    await card(page, '2026-11').getByRole('link').click()
    await expect(page).toHaveURL(/\/clinic\/accounting\/2026-11$/)
    await expect(page.getByRole('heading', { level: 1, name: 'November 2026' })).toBeVisible()
    await page.getByRole('link', { name: 'Back to accounting' }).click()
    await expect(page).toHaveURL(/view=month/)
  })

  test('a day in detail: stat cards, and a work that opens to its items and payments', async ({
    page,
  }) => {
    const api = await mockAccountingApi(page)
    await openAccounting(page)
    await card(page, '2026-12-22').getByRole('link').click()

    await expect(page).toHaveURL(/\/clinic\/accounting\/2026-12-22$/)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Tuesday, December 22, 2026' }),
    ).toBeVisible()
    expect(api.periods).toContain('2026-12-22')

    const stats = page.locator('[data-slot="stat-card"]')
    await expect(stats.filter({ hasText: 'Net' })).toContainText('$280')
    await expect(stats.filter({ hasText: 'Received' })).toContainText('Payments: 2')
    await expect(stats.filter({ hasText: 'Refunded' })).toContainText('$0')
    await expect(stats.filter({ hasText: 'Works' })).toContainText('1')

    const table = page.getByRole('table', { name: 'Works paid in this period' })
    const workRow = table.locator('[data-work="w1"]')
    await expect(workRow).toContainText('Filling')
    await expect(workRow).toContainText('Lina Haddad')
    await expect(workRow).toContainText('$330')
    await expect(workRow).toContainText('$280')

    const toggle = workRow.getByRole('button', { name: /Show details of Filling/ })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    const details = page.locator('#work-details-w1')
    await expect(details).toContainText('What this work includes')
    await expect(details).toContainText('3 × $100')
    await expect(details).toContainText('$300')
    await expect(details).toContainText('Cleaning')
    await expect(details).toContainText('Payments in this period')
    await expect(details).toContainText('cash')
    await expect(details).toContainText('$200')
    await workRow.getByRole('button', { name: /Hide details of Filling/ }).click()
    await expect(details).toBeHidden()

    await page.getByRole('link', { name: 'Back to accounting' }).click()
    await expect(page).toHaveURL(/view=day&month=2026-12/)
  })

  test('a period that does not exist says so', async ({ page }) => {
    await mockAccountingApi(page)
    await page.clock.setFixedTime(NOW)
    await page.goto('/clinic/accounting/2026-02-30')
    await expect(page.getByText('This day or month does not exist.')).toBeVisible()
  })

  test('Arabic: translated and right-to-left', async ({ page }) => {
    await mockAccountingApi(page)
    await page.route(/\/api\/v1\/(doctors|work-categories)(\?.*)?$/, (route) =>
      route.fulfill({ json: { data: [], meta: { page: 1, limit: 100, total: 0 } } }),
    )
    await page.clock.setFixedTime(NOW)
    await page.goto('/clinic/settings')
    await page.getByRole('radio', { name: 'العربية' }).click()
    await page.goto('/clinic/accounting')

    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(page.getByRole('heading', { level: 1, name: 'المحاسبة' })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'الأيام' })).toBeVisible()
    await expect(card(page, '2026-12-22')).toContainText('اليوم')
  })
})
