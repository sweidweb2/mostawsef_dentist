import { expect, type Page, test } from '@playwright/test'

import { mockAuthApi, OWNER, signIn } from './helpers/mockApi'

/**
 * SUPER portal · Monitoring: Activity logs + System errors pages (stat cards, filters,
 * numbered pagination, page size, details panel, resolve). The API is faked in the browser.
 */

const ACTIVITY_TOTAL = 45

function activityRow(i: number) {
  const failed = i % 5 === 0
  return {
    id: `act_${i}`,
    action: failed ? 'auth.login' : 'doctor.update',
    entity: failed ? 'user' : 'doctor',
    entityId: failed ? null : `doc_${i}`,
    outcome: failed ? 'FAILURE' : 'SUCCESS',
    meta: failed ? { reason: 'wrong-password' } : null,
    ip: '127.0.0.1',
    userAgent: 'Playwright',
    requestId: `req_${i}`,
    createdAt: new Date(Date.UTC(2026, 11, 22, 12, 0, 0) - i * 60_000).toISOString(),
    user: failed ? null : { id: OWNER.user.id, email: OWNER.email, role: 'SUPER' },
  }
}

type ActivityRow = ReturnType<typeof activityRow>

/** A copy of `row` without `keys` — list rows leave out the fields only the detail carries. */
function omit<T extends object, K extends keyof T>(row: T, keys: K[]): Omit<T, K> {
  return Object.fromEntries(
    Object.entries(row).filter(([key]) => !keys.includes(key as K)),
  ) as Omit<T, K>
}

const ERROR_ROW = {
  id: 'err_1',
  source: 'API',
  severity: 'CRITICAL',
  name: 'PrismaClientKnownRequestError',
  code: 'INTERNAL_ERROR',
  message: 'PrismaClientKnownRequestError P1001',
  stack: 'PrismaClientKnownRequestError P1001\n    at repo.ts:10',
  path: '/api/v1/appointments',
  method: 'GET',
  status: 500,
  meta: null,
  requestId: 'req_err_1',
  userId: null,
  createdAt: '2026-12-22T10:00:00.000Z',
  resolvedAt: null,
  resolvedBy: null,
}

async function mockLogsApi(page: Page) {
  const requests = { activity: [] as URLSearchParams[], errors: [] as URLSearchParams[] }
  const all = Array.from({ length: ACTIVITY_TOTAL }, (_, i) => activityRow(i + 1))

  await page.route(
    (url) => url.pathname.endsWith('/api/v1/activity-logs'),
    async (route) => {
      const params = new URL(route.request().url()).searchParams
      requests.activity.push(params)
      const page_ = Number(params.get('page') ?? 1)
      const limit = Number(params.get('limit') ?? 20)
      const outcome = params.get('outcome')
      const rows = outcome ? all.filter((row) => row.outcome === outcome) : all
      // List rows leave out the heavy fields; the detail endpoint carries them.
      const listRow = (row: ActivityRow) => omit(row, ['meta', 'userAgent'])
      await route.fulfill({
        json: {
          data: rows.slice((page_ - 1) * limit, page_ * limit).map(listRow),
          meta: { page: page_, limit, total: rows.length },
        },
      })
    },
  )
  await page.route(
    (url) => /\/api\/v1\/activity-logs\/act_\d+$/.test(url.pathname),
    async (route) => {
      const id = new URL(route.request().url()).pathname.split('/').pop()
      const row = all.find((r) => r.id === id)
      await route.fulfill(row ? { json: row } : { status: 404, json: {} })
    },
  )
  await page.route('**/api/v1/activity-logs/stats', (route) =>
    route.fulfill({
      json: {
        total: ACTIVITY_TOTAL,
        last24h: 12,
        failed24h: 3,
        activeUsers24h: 1,
        actions: ['auth.login', 'doctor.update'],
      },
    }),
  )

  let resolved = false
  const current = () =>
    resolved
      ? {
          ...ERROR_ROW,
          resolvedAt: '2026-12-22T11:00:00.000Z',
          resolvedBy: { id: OWNER.user.id, email: OWNER.email },
        }
      : ERROR_ROW
  await page.route(
    (url) => url.pathname.endsWith('/api/v1/error-logs'),
    async (route) => {
      const params = new URL(route.request().url()).searchParams
      requests.errors.push(params)
      // List rows leave out the stack and context; the detail endpoint carries them.
      const row = omit(current(), ['stack', 'meta'])
      const rows = params.get('state') === 'resolved' && !resolved ? [] : [row]
      await route.fulfill({
        json: { data: rows, meta: { page: 1, limit: 20, total: rows.length } },
      })
    },
  )
  await page.route('**/api/v1/error-logs/stats', (route) =>
    route.fulfill({
      json: { total: 1, open: resolved ? 0 : 1, openCritical: resolved ? 0 : 1, last24h: 1 },
    }),
  )
  await page.route('**/api/v1/error-logs/err_1', async (route) => {
    if (route.request().method() === 'PATCH') {
      resolved = (route.request().postDataJSON() as { resolved: boolean }).resolved
    }
    await route.fulfill({ json: { ...current(), user: null } })
  })
  await page.route('**/api/v1/error-logs/client', (route) => route.fulfill({ status: 204 }))

  return requests
}

async function openMonitoringPage(page: Page, link: 'Activity logs' | 'System errors') {
  await page.goto('/login')
  await signIn(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: link }).click()
  await expect(page.getByRole('heading', { level: 1, name: link })).toBeVisible()
}

test.describe('monitoring: activity logs', () => {
  test('shows stat cards and the first page of records', async ({ page }) => {
    await mockAuthApi(page)
    await mockLogsApi(page)
    await openMonitoringPage(page, 'Activity logs')

    const summary = page.getByRole('region', { name: 'Activity summary' })
    await expect(summary).toContainText('Total events45')
    await expect(summary).toContainText('Failed (24h)3')

    const table = page.getByRole('table', { name: 'Activity logs' })
    await expect(table.locator('tbody tr')).toHaveCount(20)
    await expect(page.getByText('Showing 1–20 of 45')).toBeVisible()
  })

  test('pages with centered numbered pagination and a page-size picker', async ({ page }) => {
    await mockAuthApi(page)
    const requests = await mockLogsApi(page)
    await openMonitoringPage(page, 'Activity logs')

    await expect(page.getByRole('button', { name: 'Page 1' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await page.getByRole('button', { name: 'Page 3' }).click()
    await expect(page.getByText('Showing 41–45 of 45')).toBeVisible()
    await expect(page).toHaveURL(/page=3/)
    await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled()

    await page.getByRole('combobox', { name: 'Rows per page' }).click()
    await page.getByRole('option', { name: '50' }).click()
    await expect(page.getByText('Showing 1–45 of 45')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Page 2' })).toHaveCount(0)
    expect(requests.activity.at(-1)?.get('limit')).toBe('50')
    expect(requests.activity.at(-1)?.get('page')).toBe('1')
  })

  test('filters by outcome and search text, and resets', async ({ page }) => {
    await mockAuthApi(page)
    const requests = await mockLogsApi(page)
    await openMonitoringPage(page, 'Activity logs')

    await page.getByRole('combobox', { name: 'Outcome' }).click()
    await page.getByRole('option', { name: 'Failed' }).click()
    await expect(page.getByText('Showing 1–9 of 9')).toBeVisible()
    expect(requests.activity.at(-1)?.get('outcome')).toBe('FAILURE')

    await page.getByRole('searchbox', { name: 'Search activity' }).fill('login')
    await expect.poll(() => requests.activity.at(-1)?.get('q')).toBe('login')

    await page.getByRole('button', { name: 'Reset' }).click()
    await expect(page.getByText('Showing 1–20 of 45')).toBeVisible()
    await expect(page.getByRole('searchbox', { name: 'Search activity' })).toHaveValue('')
  })

  test('opens the details of a record from its row icon', async ({ page }) => {
    await mockAuthApi(page)
    await mockLogsApi(page)
    await openMonitoringPage(page, 'Activity logs')

    await page.getByRole('button', { name: 'View details of auth.login' }).first().click()

    const details = page.getByRole('dialog')
    await expect(details).toContainText('auth.login')
    await expect(details).toContainText('Failed')
    await expect(details).toContainText('req_5')
    await expect(details.getByLabel('Context')).toContainText('wrong-password')
    await expect(details).toContainText('Playwright')
  })

  test('a failed details request says so and can be retried', async ({ page }) => {
    await mockAuthApi(page)
    await mockLogsApi(page)
    let fail = true
    // Registered last, so it wins over the detail mock while `fail` is set.
    await page.route(
      (url) => url.pathname.endsWith('/api/v1/activity-logs/act_5'),
      async (route) => {
        if (!fail) return route.fallback()
        await route.fulfill({
          status: 500,
          json: { error: { code: 'INTERNAL_ERROR', message: 'Detail unavailable' } },
        })
      },
    )
    await openMonitoringPage(page, 'Activity logs')

    await page.getByRole('button', { name: 'View details of auth.login' }).first().click()
    const details = page.getByRole('dialog')
    await expect(details).toContainText('req_5')
    const retry = details.getByRole('button', { name: 'Try again' })
    await expect(retry).toBeVisible()
    fail = false
    await retry.click()
    await expect(details.getByLabel('Context')).toContainText('wrong-password')
    await expect(details).toContainText('Playwright')
  })
})

test.describe('monitoring: system errors', () => {
  test('lists errors, opens one and marks it resolved', async ({ page }) => {
    await mockAuthApi(page)
    await mockLogsApi(page)
    await openMonitoringPage(page, 'System errors')

    const summary = page.getByRole('region', { name: 'Error summary' })
    await expect(summary).toContainText('Open errors1')

    const table = page.getByRole('table', { name: 'System errors' })
    await expect(table).toContainText('PrismaClientKnownRequestError P1001')
    await expect(table).toContainText('Critical')

    await page
      .getByRole('button', { name: /View details of PrismaClientKnownRequestError/ })
      .click()
    const details = page.getByRole('dialog')
    await expect(details.getByLabel('Stack trace')).toContainText('repo.ts:10')

    await details.getByRole('button', { name: 'Mark as resolved' }).click()
    await expect(page.getByText('Error marked as resolved')).toBeVisible()
    await expect(details.getByRole('button', { name: 'Reopen' })).toBeVisible()
    await expect(details).toContainText(`by ${OWNER.email}`)

    // The modal panel hides the page from assistive tech; close it to read the refreshed stats.
    await page.keyboard.press('Escape')
    await expect(details).toBeHidden()
    await expect(summary).toContainText('Open errors0')
    await expect(table).toContainText('Resolved')
  })

  test('filters by status', async ({ page }) => {
    await mockAuthApi(page)
    const requests = await mockLogsApi(page)
    await openMonitoringPage(page, 'System errors')

    await page.getByRole('combobox', { name: 'Status' }).click()
    await page.getByRole('option', { name: 'Resolved' }).click()

    await expect(page.getByText('No errors match these filters.')).toBeVisible()
    expect(requests.errors.at(-1)?.get('state')).toBe('resolved')
    await expect(page).toHaveURL(/state=resolved/)
  })
})

test('a non-SUPER account has no Monitoring pages', async ({ page }) => {
  await mockAuthApi(page)
  await mockLogsApi(page)
  // Registered last, so it wins over mockAuthApi's login handler.
  await page.route('**/api/v1/auth/login', (route) =>
    route.fulfill({
      json: {
        user: { ...OWNER.user, role: 'USER' },
        tokens: { accessToken: 'e2e-access' },
      },
    }),
  )
  await page.goto('/login?next=%2Factivity-logs')
  await signIn(page)

  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('link', { name: 'Activity logs' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'System errors' })).toHaveCount(0)
})
