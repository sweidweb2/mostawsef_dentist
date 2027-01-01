import { expect, type Page, test } from '@playwright/test'

import {
  type AccountingPeriod,
  type AccountingSummary,
  type AccountingWorkRow,
  centerPercentOf,
  type Settlement,
  type SettlementDetails,
  type SettlementInput,
  settlementShares,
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
  paymentCount: 3,
  appointmentCount: 0,
  patientId: 'p1',
  doctorId: 'd1',
  patient: { id: 'p1', fullName: 'Lina Haddad', fileNumber: 'F-001' },
  doctor: { id: 'd1', name: 'Dr. Sami' },
  items: [
    {
      id: 'i1',
      workCategoryId: 'c1',
      workCategory: { id: 'c1', name: 'Filling' },
      chartType: null,
      teeth: [],
      addedOn: '2026-01-01',
      price: 100,
      quantity: 3,
      amount: 300,
    },
    {
      id: 'i2',
      workCategoryId: 'c2',
      workCategory: { id: 'c2', name: 'Cleaning' },
      chartType: null,
      teeth: [],
      addedOn: '2026-01-01',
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
  const doctorIds: Array<string | null> = []
  await page.route(/\/api\/v1\/accounting\/period\?/, (route) => {
    const url = new URL(route.request().url())
    const period = url.searchParams.get('period')!
    const doctorId = url.searchParams.get('doctorId')
    periods.push(period)
    doctorIds.push(doctorId)
    // Dr. Sami (d1) has the one work; Dr. Rami (d2) had only a refund in the period.
    const onlyRami = doctorId === 'd2'
    const body: AccountingPeriod = {
      from: period.length === 10 ? period : `${period}-01`,
      to: '',
      totals: onlyRami ? { ...totals(0, 20, 1), works: 0 } : { ...totals(280, 0, 2), works: 1 },
      rows: onlyRami
        ? { data: [], meta: { page: 1, limit: 20, total: 0 } }
        : { data: [row], meta: { page: 1, limit: 20, total: 1 } },
      doctors: [
        { id: 'd2', name: 'Dr. Rami' },
        { id: 'd1', name: 'Dr. Sami' },
      ],
    }
    return route.fulfill({ json: body })
  })
  const settlements = await mockSettlementsApi(page)
  return { periods, doctorIds, settlements }
}

/**
 * Stateful fake of the settlement endpoints: one active settlement per doctor/day, void with a
 * reason, and the clinic split in settings (45% by default). Dr. Sami's day nets $280.
 */
async function mockSettlementsApi(page: Page, seed: SettlementDetails[] = []) {
  const rows: SettlementDetails[] = [...seed]
  const created: SettlementInput[] = []
  const voided: Array<{ id: string; reason: string }> = []
  let doctorPercent = 45
  const settingsPuts: number[] = []
  // The list and the writes answer without the snapshot.
  const strip = (details: SettlementDetails): Settlement => {
    const rest: Partial<SettlementDetails> = { ...details }
    delete rest.snapshot
    return rest as Settlement
  }

  await page.route(/\/api\/v1\/accounting\/settings$/, async (route) => {
    if (route.request().method() === 'PUT') {
      doctorPercent = (route.request().postDataJSON() as { doctorPercent: number }).doctorPercent
      settingsPuts.push(doctorPercent)
    }
    return route.fulfill({ json: { doctorPercent } })
  })
  await page.route(/\/api\/v1\/accounting\/settlements(\?.*)?$/, async (route) => {
    const request = route.request()
    if (request.method() === 'POST') {
      const input = request.postDataJSON() as SettlementInput
      if (rows.some((r) => r.day === input.day && r.doctorId === input.doctorId && !r.voidedAt)) {
        return route.fulfill({
          status: 409,
          json: { code: 'SETTLEMENT_EXISTS', message: 'Already settled' },
        })
      }
      created.push(input)
      const shares = settlementShares(280, input.lab, input.doctorPercent)
      const saved: SettlementDetails = {
        id: `s${rows.length + 1}`,
        day: input.day,
        doctorId: input.doctorId,
        doctorName: 'Dr. Sami',
        total: 280,
        lab: input.lab,
        ...shares,
        doctorPercent: input.doctorPercent,
        centerPercent: centerPercentOf(input.doctorPercent),
        createdAt: NOW.toISOString(),
        voidedAt: null,
        voidReason: null,
        isChanged: false,
        snapshot: {
          doctor: { id: 'd1', name: 'Dr. Sami' },
          totals: { ...totals(280, 0, 2), works: 1 },
          rows: [row],
        },
      }
      rows.unshift(saved)
      return route.fulfill({ status: 201, json: strip(saved) })
    }
    const url = new URL(request.url())
    const period = url.searchParams.get('period')!
    const doctorId = url.searchParams.get('doctorId')
    const list = rows.filter(
      (r) => r.day.startsWith(period) && (!doctorId || r.doctorId === doctorId),
    )
    const active = list.filter((r) => !r.voidedAt)
    const sum = (key: 'total' | 'lab' | 'doctorAmount' | 'centerAmount') =>
      active.reduce((n, r) => n + r[key], 0)
    return route.fulfill({
      json: {
        from: period,
        to: '',
        totals: {
          count: active.length,
          total: sum('total'),
          lab: sum('lab'),
          doctorAmount: sum('doctorAmount'),
          centerAmount: sum('centerAmount'),
        },
        rows: { data: list.map(strip), meta: { page: 1, limit: 20, total: list.length } },
      },
    })
  })
  await page.route(/\/api\/v1\/accounting\/settlements\/[^/]+(\/void)?$/, async (route) => {
    const url = new URL(route.request().url())
    const [, id, action] = /settlements\/([^/]+)(\/void)?$/.exec(url.pathname)!
    const found = rows.find((r) => r.id === id)
    if (!found)
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Missing' } })
    if (action) {
      const { reason } = route.request().postDataJSON() as { reason: string }
      voided.push({ id: id!, reason })
      Object.assign(found, { voidedAt: NOW.toISOString(), voidReason: reason, isChanged: false })
      return route.fulfill({ json: strip(found) })
    }
    return route.fulfill({ json: found })
  })
  return { created, voided, settingsPuts }
}

/** A saved settlement of Dr. Sami's 2026-12-22 (lab $80, 45%). */
function savedSettlement(over: Partial<SettlementDetails> = {}): SettlementDetails {
  const shares = settlementShares(280, 80, 45)
  return {
    id: 'seed1',
    day: '2026-12-22',
    doctorId: 'd1',
    doctorName: 'Dr. Sami',
    total: 280,
    lab: 80,
    ...shares,
    doctorPercent: 45,
    centerPercent: 55,
    createdAt: NOW.toISOString(),
    voidedAt: null,
    voidReason: null,
    isChanged: false,
    snapshot: {
      doctor: { id: 'd1', name: 'Dr. Sami' },
      totals: { ...totals(280, 0, 2), works: 1 },
      rows: [row],
    },
    ...over,
  }
}

/** The clinic's doctors (the period page names a filtered doctor without money from it). */
async function mockDoctors(page: Page, doctors: Array<{ id: string; name: string }>) {
  await page.route(/\/api\/v1\/doctors(\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        data: doctors.map((d) => ({
          ...d,
          phone: null,
          isActive: true,
          createdAt: '',
          updatedAt: '',
        })),
        meta: { page: 1, limit: 100, total: doctors.length },
      },
    }),
  )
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

  test('a period filtered by doctor with tabs; the filter is kept in the URL', async ({ page }) => {
    const api = await mockAccountingApi(page)
    await mockDoctors(page, [
      { id: 'd1', name: 'Dr. Sami' },
      { id: 'd2', name: 'Dr. Rami' },
    ])
    await page.clock.setFixedTime(NOW)
    await page.goto('/clinic/accounting/2026-12')

    const tabs = page.getByRole('tablist', { name: 'Doctor' })
    await expect(tabs.getByRole('tab')).toHaveText(['All doctors', 'Dr. Rami', 'Dr. Sami'])
    await expect(tabs.getByRole('tab', { name: 'All doctors' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    const table = page.getByRole('table', { name: 'Works paid in this period' })
    await expect(table.locator('[data-work="w1"]')).toBeVisible()

    await tabs.getByRole('tab', { name: 'Dr. Rami' }).click()
    await expect(page).toHaveURL(/\/clinic\/accounting\/2026-12\?doctor=d2$/)
    await expect.poll(() => api.doctorIds.at(-1)).toBe('d2')
    const stats = page.locator('[data-slot="stat-card"]')
    await expect(stats.filter({ hasText: 'Refunded' })).toContainText('$20')
    await expect(table.locator('[data-work="w1"]')).toBeHidden()

    await page.reload()
    await expect(tabs.getByRole('tab', { name: 'Dr. Rami' })).toHaveAttribute(
      'aria-selected',
      'true',
    )

    await tabs.getByRole('tab', { name: 'All doctors' }).click()
    await expect(page).toHaveURL(/\/clinic\/accounting\/2026-12$/)
    await expect(table.locator('[data-work="w1"]')).toBeVisible()
  })

  test('a filtered doctor without money stays a selected tab; an unknown one is dropped', async ({
    page,
  }) => {
    const api = await mockAccountingApi(page)
    await mockDoctors(page, [
      { id: 'd1', name: 'Dr. Sami' },
      { id: 'd2', name: 'Dr. Rami' },
      { id: 'd3', name: 'Dr. Lina' },
    ])
    await page.clock.setFixedTime(NOW)
    await page.goto('/clinic/accounting/2026-12?doctor=d3')
    const tabs = page.getByRole('tablist', { name: 'Doctor' })
    await expect(tabs.getByRole('tab', { name: 'Dr. Lina' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect.poll(() => api.doctorIds.at(-1)).toBe('d3')

    await page.goto('/clinic/accounting/2026-12?doctor=gone')
    await expect(page).toHaveURL(/\/clinic\/accounting\/2026-12$/)
    await expect(tabs.getByRole('tab', { name: 'All doctors' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(api.doctorIds).not.toContain('gone')
  })

  test('a month goes back to the months of its own year; a bad month in the URL is ignored', async ({
    page,
  }) => {
    await mockAccountingApi(page)
    await page.clock.setFixedTime(NOW)
    await page.goto('/clinic/accounting/2025-12')
    await page.getByRole('link', { name: 'Back to accounting' }).click()
    await expect(page).toHaveURL(/view=month&month=2025-12/)
    await expect(page.getByRole('group', { name: 'Year' })).toContainText('2025')

    await page.goto('/clinic/accounting?view=day&month=2026-13')
    await expect(page.getByRole('group', { name: 'Year' })).toContainText('2026')
    await expect(page.getByRole('heading', { level: 2, name: 'December 2026' })).toBeVisible()
  })

  test('a period that does not exist says so', async ({ page }) => {
    await mockAccountingApi(page)
    await page.clock.setFixedTime(NOW)
    await page.goto('/clinic/accounting/2026-02-30')
    await expect(page.getByText('This day or month does not exist.')).toBeVisible()
  })

  test.describe('settlements', () => {
    const DOCTORS = [
      { id: 'd1', name: 'Dr. Sami' },
      { id: 'd2', name: 'Dr. Rami' },
    ]
    const panel = (page: Page) => page.getByRole('region', { name: 'Settle the day' })
    const share = (page: Page, key: string) => panel(page).locator(`[data-share="${key}"]`)

    test('a day without a doctor asks to pick one; a doctor gets the settle form', async ({
      page,
    }) => {
      await mockAccountingApi(page)
      await mockDoctors(page, DOCTORS)
      await page.clock.setFixedTime(NOW)
      await page.goto('/clinic/accounting/2026-12-22')
      await expect(page.getByText('Pick a doctor above to settle their day.')).toBeVisible()
      await expect(page.getByRole('table', { name: 'Settlements in this period' })).toBeVisible()

      await page
        .getByRole('tablist', { name: 'Doctor' })
        .getByRole('tab', { name: 'Dr. Sami' })
        .click()
      await expect(panel(page).getByLabel('Total')).toHaveValue('$280')
      await expect(panel(page).getByLabel('Total')).toHaveAttribute('readonly', '')
      // The clinic default split until it is changed.
      await expect(panel(page).getByLabel('Doctor %')).toHaveValue('45')
      await expect(panel(page).getByLabel('Center %')).toHaveValue('55')
      await expect(share(page, 'doctor')).toContainText('$126')
      await expect(share(page, 'center')).toContainText('$154')
    })

    test('takes off the lab, splits the rest, saves, then voids with a reason', async ({
      page,
    }) => {
      const api = await mockAccountingApi(page)
      await mockDoctors(page, DOCTORS)
      await page.clock.setFixedTime(NOW)
      await page.goto('/clinic/accounting/2026-12-22?doctor=d1')

      await panel(page).getByLabel('Lab').fill('80')
      await expect(share(page, 'remaining')).toContainText('$200')
      await expect(share(page, 'doctor')).toContainText('$90')
      await expect(share(page, 'center')).toContainText('$110')
      // Editing one percent moves the other.
      await panel(page).getByLabel('Center %').fill('50')
      await expect(panel(page).getByLabel('Doctor %')).toHaveValue('50')
      await expect(share(page, 'doctor')).toContainText('$100')

      await panel(page).getByRole('button', { name: 'Save settlement' }).click()
      await expect(page.getByText('Settlement saved')).toBeVisible()
      expect(api.settlements.created).toEqual([
        { day: '2026-12-22', doctorId: 'd1', lab: 80, doctorPercent: 50 },
      ])
      await expect(panel(page)).toContainText('Day settled')
      await expect(share(page, 'doctor')).toContainText('$100')

      // The snapshot: the works and payments as they were saved.
      await panel(page).getByRole('button', { name: 'View snapshot' }).click()
      const snapshot = page.getByRole('dialog', { name: 'Settlement snapshot' })
      await expect(snapshot).toContainText('Dr. Sami')
      await expect(
        snapshot.getByRole('table', { name: 'Works in this snapshot' }).locator('[data-work="w1"]'),
      ).toContainText('Lina Haddad')
      await page.keyboard.press('Escape')
      await expect(snapshot).toBeHidden()

      await panel(page).getByRole('button', { name: 'Void' }).click()
      const dialog = page.getByRole('dialog', { name: 'Void this settlement?' })
      await dialog.getByRole('button', { name: 'Void settlement' }).click()
      await expect(dialog.getByText('A reason is required')).toBeVisible()
      expect(api.settlements.voided).toHaveLength(0)
      await dialog.getByLabel('Reason').fill('Wrong lab')
      await dialog.getByRole('button', { name: 'Void settlement' }).click()
      await expect(dialog).toBeHidden()
      expect(api.settlements.voided).toEqual([{ id: 's1', reason: 'Wrong lab' }])

      // The day can be settled again; the voided one stays in the history.
      await expect(panel(page).getByRole('button', { name: 'Save settlement' })).toBeVisible()
      await expect(panel(page)).toContainText('Voided settlements (1)')
    })

    test('a lab above the total is refused before anything is sent', async ({ page }) => {
      const api = await mockAccountingApi(page)
      await mockDoctors(page, DOCTORS)
      await page.clock.setFixedTime(NOW)
      await page.goto('/clinic/accounting/2026-12-22?doctor=d1')
      await panel(page).getByLabel('Lab').fill('280.01')
      await expect(panel(page).getByText('Lab cannot be more than the total')).toBeVisible()
      await panel(page).getByRole('button', { name: 'Save settlement' }).click()
      expect(api.settlements.created).toHaveLength(0)
    })

    test('a day with more refunded than received settles negatively, without a lab', async ({
      page,
    }) => {
      const api = await mockAccountingApi(page)
      await mockDoctors(page, DOCTORS)
      await page.clock.setFixedTime(NOW)
      // Dr. Rami only had a refund: his net is −$20, and he gives back his 45%.
      await page.goto('/clinic/accounting/2026-12-22?doctor=d2')
      await expect(panel(page).locator('[data-notice="refund-day"]')).toContainText(
        'More refunded than received',
      )
      await expect(panel(page).getByLabel('Lab')).toBeDisabled()
      await expect(share(page, 'doctor')).toContainText('-$9')
      await expect(share(page, 'center')).toContainText('-$11')
      await panel(page).getByRole('button', { name: 'Save settlement' }).click()
      expect(api.settlements.created).toEqual([
        { day: '2026-12-22', doctorId: 'd2', lab: 0, doctorPercent: 45 },
      ])
    })

    test('today warns the day is not over; a day to come cannot be settled', async ({ page }) => {
      await mockAccountingApi(page)
      await mockDoctors(page, DOCTORS)
      await page.clock.setFixedTime(NOW)
      await page.goto('/clinic/accounting/2026-12-22?doctor=d1')
      await expect(panel(page).locator('[data-notice="today-open"]')).toContainText(
        'The day isn’t over',
      )
      await page.goto('/clinic/accounting/2026-12-23?doctor=d1')
      await expect(panel(page)).toContainText('This day hasn’t come yet')
      await expect(panel(page).getByRole('button', { name: 'Save settlement' })).toHaveCount(0)
    })

    test('a settled day whose payments changed is flagged', async ({ page }) => {
      await mockAccountingApi(page)
      await page.unroute(/\/api\/v1\/accounting\/settlements(\?.*)?$/)
      await page.unroute(/\/api\/v1\/accounting\/settlements\/[^/]+(\/void)?$/)
      await mockSettlementsApi(page, [savedSettlement({ isChanged: true })])
      await mockDoctors(page, DOCTORS)
      await page.clock.setFixedTime(NOW)
      await page.goto('/clinic/accounting/2026-12-22?doctor=d1')
      await expect(panel(page)).toContainText('Day settled')
      await expect(panel(page).getByRole('alert')).toContainText('Changed since settled')
    })

    test('a month lists its settlements with the sums of the active ones', async ({ page }) => {
      await mockAccountingApi(page)
      await page.unroute(/\/api\/v1\/accounting\/settlements(\?.*)?$/)
      await page.unroute(/\/api\/v1\/accounting\/settlements\/[^/]+(\/void)?$/)
      await mockSettlementsApi(page, [
        savedSettlement(),
        savedSettlement({ id: 'old', voidedAt: NOW.toISOString(), voidReason: 'Typo' }),
      ])
      await mockDoctors(page, DOCTORS)
      await page.clock.setFixedTime(NOW)
      await page.goto('/clinic/accounting/2026-12')

      const table = page.getByRole('table', { name: 'Settlements in this period' })
      await expect(table.locator('[data-settlement="seed1"]')).toContainText('Active')
      await expect(table.locator('[data-settlement="seed1"]')).toContainText('$90')
      await expect(table.locator('[data-settlement="old"]')).toContainText('Voided')
      // Only the active one is summed.
      await expect(page.getByTestId('settlement-totals')).toContainText('Active: 1')
      await expect(page.getByTestId('settlement-totals')).toContainText('$110')

      await table
        .getByRole('button', { name: 'View settlement of Dr. Sami on Dec 22, 2026' })
        .first()
        .click()
      await expect(page.getByRole('dialog', { name: 'Settlement snapshot' })).toContainText(
        'Lina Haddad',
      )
    })

    test('Arabic: the settle form is translated and right-to-left', async ({ page }) => {
      await mockAccountingApi(page)
      await mockDoctors(page, DOCTORS)
      await page.route(/\/api\/v1\/work-categories(\?.*)?$/, (route) =>
        route.fulfill({ json: { data: [], meta: { page: 1, limit: 100, total: 0 } } }),
      )
      await page.clock.setFixedTime(NOW)
      await page.goto('/clinic/settings')
      await page.getByRole('radio', { name: 'العربية' }).click()
      await page.goto('/clinic/accounting/2026-12-22?doctor=d1')

      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
      const form = page.getByRole('region', { name: 'تسوية اليوم' })
      await expect(form.getByLabel('المخبر')).toBeVisible()
      await expect(form.getByLabel('نسبة الطبيب ٪')).toHaveValue('45')
      await expect(form.getByRole('button', { name: 'حفظ التسوية' })).toBeVisible()
    })

    test('the default split is set in Settings', async ({ page }) => {
      const api = await mockSettlementsApi(page)
      await page.route(/\/api\/v1\/(doctors|work-categories|backups.*)(\?.*)?$/, (route) =>
        route.fulfill({ json: { data: [], meta: { page: 1, limit: 100, total: 0 } } }),
      )
      await page.clock.setFixedTime(NOW)
      await page.goto('/clinic/settings?section=accounting')
      const doctor = page.getByLabel('Doctor share (%)')
      await expect(doctor).toHaveValue('45')
      await expect(page.getByLabel('Center share (%)')).toHaveValue('55')
      await page.getByLabel('Center share (%)').fill('60')
      await expect(doctor).toHaveValue('40')
      await page
        .locator('form')
        .filter({ has: doctor })
        .getByRole('button', { name: 'Save' })
        .click()
      await expect(page.getByText('Accounting settings saved')).toBeVisible()
      expect(api.settingsPuts).toEqual([40])
    })
  })

  test('a period shows its works and settlements as bordered cards that fold away', async ({
    page,
  }) => {
    await mockAccountingApi(page)
    await mockDoctors(page, [{ id: 'd1', name: 'Dr. Sami' }])
    await page.clock.setFixedTime(NOW)
    await page.goto('/clinic/accounting/2026-12')

    const works = page.getByRole('region', { name: 'Works paid' })
    const settlements = page.getByRole('region', { name: 'Settlements' })
    const worksTable = works.getByRole('table', { name: 'Works paid in this period' })
    await expect(worksTable.locator('[data-work]').first()).toBeVisible()
    await expect(works).toContainText(/Works: \d+/)
    await expect(
      settlements.getByRole('table', { name: 'Settlements in this period' }),
    ).toBeVisible()
    // One outer border per card.
    await expect(works).toHaveCSS('border-top-width', '1px')
    await expect(settlements).toHaveCSS('border-top-width', '1px')

    const toggle = works.getByRole('button', { name: 'Works paid' })
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    const body = page.locator(`[id="${await toggle.getAttribute('aria-controls')}"]`)
    await expect(body).toHaveAttribute('inert', '')
    await expect.poll(async () => (await body.boundingBox())?.height ?? 0).toBeLessThan(1)
    // The summary stays in the header; the other card is untouched.
    await expect(works).toContainText(/Works: \d+/)
    await expect(settlements.getByRole('button', { name: 'Settlements' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )

    // Remembered on this computer.
    await page.reload()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    await expect(worksTable.locator('[data-work]').first()).toBeVisible()

    await settlements.getByRole('button', { name: 'Settlements' }).click()
    await expect(settlements.getByRole('button', { name: 'Settlements' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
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
