import { expect, type Locator, type Page, type Route, test } from '@playwright/test'

import { resolveItemTeeth } from '../../../shared/src/teeth'
import type { WorkCategory } from '../../../shared/src/work-categories'
import { balanceOf, itemsTotal, type Work, type WorkItemInput } from '../../../shared/src/works'

/**
 * Tooth chart on work items: every work can take teeth (picked in a dialog from the item row),
 * the quantity stays typed, reopening shows the saved teeth, the work sheet shows them, paid
 * works confirm a new total.
 * The API is a stateful fake applying the shared tooth rule; clock fixed.
 */

const NOW = new Date(2026, 11, 25, 10, 0)

const patients = {
  p1: { id: 'p1', fullName: 'Lina Haddad', fileNumber: 'F-001', phone: null },
  p2: { id: 'p2', fullName: 'Sara Child', fileNumber: 'F-002', phone: null },
}
const birthDates: Record<string, string | null> = { p1: null, p2: '2022-03-01' }
const doctor = { id: 'd1', name: 'Dr. Sami' }

const category = (id: string, name: string, price: number): WorkCategory => ({
  id,
  name,
  price,
  isActive: true,
  createdAt: '',
  updatedAt: '',
})
const categories = [
  category('c1', 'Filling', 50),
  category('c2', 'Root canal', 200),
  category('c3', 'Cleaning', 30),
]

type Store = { works: Work[]; bodies: unknown[] }

function workOf(
  id: string,
  patientId: keyof typeof patients,
  items: WorkItemInput[],
  paid: number,
  previous?: Work,
): Work | string {
  const stored = []
  for (const [i, item] of items.entries()) {
    const c = categories.find((x) => x.id === item.workCategoryId)!
    const saved = previous?.items.find((x) => x.workCategoryId === item.workCategoryId) ?? null
    const resolved = resolveItemTeeth(item, saved)
    if (!resolved.ok) return resolved.reason
    stored.push({
      id: `${id}-i${i}`,
      workCategoryId: c.id,
      workCategory: { id: c.id, name: c.name },
      price: item.price,
      quantity: resolved.quantity,
      amount: itemsTotal([{ price: item.price, quantity: resolved.quantity }]),
      chartType: resolved.chartType,
      teeth: resolved.teeth,
      addedOn: '2026-01-01',
    })
  }
  const total = itemsTotal(stored)
  const remaining = Math.round((total - paid) * 100) / 100
  return {
    id,
    total,
    paid,
    remaining,
    balance: balanceOf(remaining),
    paymentCount: paid > 0 ? 1 : 0,
    appointmentCount: 0,
    patientId,
    doctorId: doctor.id,
    patient: {
      id: patientId,
      fullName: patients[patientId].fullName,
      fileNumber: patients[patientId].fileNumber,
    },
    doctor,
    items: stored,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  }
}

function seed(): Store {
  const w1 = workOf(
    'w1',
    'p1',
    [
      { workCategoryId: 'c2', price: 200, quantity: 1, chartType: 'ADULT', teeth: ['16'] },
      { workCategoryId: 'c1', price: 50, quantity: 2, chartType: 'ADULT', teeth: ['16', '26'] },
    ],
    100,
  ) as Work
  return { works: [w1], bodies: [] }
}

async function mockApi(page: Page) {
  const store = seed()
  let nextId = 1
  const page1 = <T>(rows: T[]) => ({
    data: rows,
    meta: { page: 1, limit: 100, total: rows.length },
  })

  await page.route(/\/api\/v1\/doctors(\?.*)?$/, (route) =>
    route.fulfill({
      json: page1([{ ...doctor, phone: null, isActive: true, createdAt: '', updatedAt: '' }]),
    }),
  )
  await page.route(/\/api\/v1\/work-categories(\?.*)?$/, (route) =>
    route.fulfill({ json: page1(categories) }),
  )
  await page.route(/\/api\/v1\/appointments\/lookups\/patients(\?.*)?$/, (route) =>
    route.fulfill({ json: { data: Object.values(patients) } }),
  )
  await page.route(/\/api\/v1\/patients\/(p\d)$/, (route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop() as 'p1'
    return route.fulfill({
      json: {
        ...patients[id],
        motherName: null,
        dateOfBirth: birthDates[id],
        bloodType: null,
        isActive: true,
        createdAt: '',
        updatedAt: '',
        visits: {
          total: 0,
          byStatus: { PENDING: 0, COMPLETED: 0, MISSED: 0, CANCELLED: 0 },
          firstVisit: null,
          lastVisit: null,
          nextVisit: null,
        },
        balance: { due: 0, refund: 0 },
      },
    })
  })
  await page.route(/\/api\/v1\/patients\/p\d\/appointments(\?.*)?$/, (route) =>
    route.fulfill({ json: { data: [], meta: { page: 1, limit: 10, total: 0 } } }),
  )

  await page.route(/\/api\/v1\/works(\/.*)?(\?.*)?$/, async (route: Route) => {
    const req = route.request()
    const url = new URL(req.url())
    const [, , , workId, sub] = url.pathname.split('/').filter(Boolean)
    const method = req.method()
    const refuse = (reason: string) =>
      route.fulfill({ status: 400, json: { code: 'VALIDATION_ERROR', message: reason } })

    if (!workId) {
      if (method === 'POST') {
        const input = req.postDataJSON() as { patientId: 'p1'; items: WorkItemInput[] }
        store.bodies.push(input)
        const work = workOf(`new${nextId++}`, input.patientId, input.items, 0)
        if (typeof work === 'string') return refuse(work)
        store.works.unshift(work)
        return route.fulfill({ status: 201, json: work })
      }
      const patientId = url.searchParams.get('patientId')
      return route.fulfill({
        json: page1(store.works.filter((w) => !patientId || w.patientId === patientId)),
      })
    }
    const index = store.works.findIndex((w) => w.id === workId)
    const work = store.works[index]!
    if (sub === 'timeline') return route.fulfill({ json: { workId, days: [] } })
    if (sub === 'payments')
      return route.fulfill({ json: { data: [], meta: { page: 1, limit: 20, total: 0 } } })
    if (method === 'PATCH') {
      const input = req.postDataJSON() as { items: WorkItemInput[] }
      store.bodies.push(input)
      const updated = workOf(work.id, work.patientId as 'p1', input.items, work.paid, work)
      if (typeof updated === 'string') return refuse(updated)
      store.works[index] = updated
      return route.fulfill({ json: updated })
    }
    return route.fulfill({ json: work })
  })
  // The patient's treated teeth and one tooth's history, from the store (like the API).
  await page.route(/\/api\/v1\/works\/teeth(\?.*)?$/, (route) => {
    const patientId = new URL(route.request().url()).searchParams.get('patientId')
    const own = store.works.filter((w) => w.patientId === patientId)
    const teeth = [...new Set(own.flatMap((w) => w.items.flatMap((i) => i.teeth)))].sort()
    return route.fulfill({ json: { patientId, teeth } })
  })
  await page.route(/\/api\/v1\/works\/teeth\/history(\?.*)?$/, (route) => {
    const query = new URL(route.request().url()).searchParams
    const rows = store.works
      .filter((w) => w.patientId === query.get('patientId'))
      .flatMap((w) =>
        w.items
          .filter((i) => i.teeth.includes(query.get('tooth')!))
          .map((i) => ({
            workItemId: i.id,
            workId: w.id,
            createdAt: w.createdAt,
            addedOn: w.createdAt.slice(0, 10),
            chartType: i.chartType,
            workCategory: { id: i.workCategory.id, name: i.workCategory.name },
            doctor: w.doctor,
          })),
      )
    return route.fulfill({ json: { data: rows, meta: { page: 1, limit: 10, total: rows.length } } })
  })
  return store
}

/** The chosen work's body card on the patient's Works tab. */
const sheet = (page: Page) =>
  page.locator('[data-slot="card"]', { has: page.locator('#work-body-title') })
const tooth = (scope: ReturnType<Page['locator']>, code: string) =>
  scope.locator(`[data-tooth="${code}"]`)

/** "New work" on the patient's Works tab (the patient is already chosen). */
async function startNewWork(page: Page, patientId: keyof typeof patients) {
  await page.goto(`/clinic/patients/${patientId}?tab=works`)
  await page.getByRole('button', { name: 'New work' }).click()
  const dialog = page.getByRole('dialog', { name: 'New work' })
  await dialog.getByRole('combobox', { name: 'Doctor' }).click()
  await page.getByRole('option', { name: 'Dr. Sami' }).click()
  return dialog
}

/** A new work with two rows: Filling and Cleaning (both take teeth). */
async function startWorkWithTwoRows(page: Page) {
  const dialog = await startNewWork(page, 'p1')
  await dialog.locator('#work-items-0-category').click()
  await page.getByRole('option', { name: 'Filling' }).click()
  await dialog.getByRole('button', { name: 'Add another work' }).click()
  await dialog.locator('#work-items-1-category').click()
  await page.getByRole('option', { name: 'Cleaning' }).click()
  return dialog
}

/** The column headers above the work rows (shown only in the wide layout). */
const itemHeaders = (dialog: Locator) => dialog.locator('fieldset > div').first()

/** Work, quantity and price inputs of one row. */
async function rowBoxes(dialog: Locator, i: number) {
  const box = async (field: string) =>
    (await dialog.locator(`#work-items-${i}-${field}`).boundingBox())!
  return [await box('category'), await box('quantity'), await box('price')] as const
}

test.describe('clinic: tooth chart on work items', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(NOW)
  })

  test('any work takes teeth; the quantity stays typed; saved with its chart', async ({ page }) => {
    const store = await mockApi(page)
    const dialog = await startNewWork(page, 'p1')

    // No work picked yet: no tooth button. Once picked, every work has one.
    await expect(dialog.getByTestId('work-items-0-teeth')).toHaveCount(0)
    await dialog.getByRole('combobox', { name: 'Work' }).click()
    await page.getByRole('option', { name: 'Cleaning' }).click()
    await expect(dialog.getByTestId('work-items-0-teeth')).toBeVisible()

    await dialog.getByRole('combobox', { name: 'Work' }).click()
    await page.getByRole('option', { name: 'Filling' }).click()
    await dialog.locator('#work-items-0-quantity').fill('3')

    await dialog.getByTestId('work-items-0-teeth').click()
    const teeth = page.getByRole('dialog', { name: 'Teeth · Filling' })
    // No birth date: the adult chart. Teeth are optional: saving none is allowed.
    await expect(teeth.getByRole('tab', { name: 'Adult' })).toHaveAttribute('aria-selected', 'true')
    await expect(teeth.getByRole('button', { name: 'Save teeth' })).toBeEnabled()
    await tooth(teeth, '16').click()
    await tooth(teeth, '26').focus()
    await page.keyboard.press('Enter')
    await expect(tooth(teeth, '16')).toHaveAttribute('aria-pressed', 'true')
    await expect(tooth(teeth, '16')).toHaveAttribute('aria-label', /Upper right first molar/)
    await expect(teeth.getByTestId('teeth-selected')).toContainText('16, 26')
    await teeth.getByRole('button', { name: 'Save teeth' }).click()
    await expect(teeth).toHaveCount(0)

    // Back in the form: the typed quantity is kept and editable; the total follows it.
    await expect(dialog.locator('#work-items-0-quantity')).toHaveValue('3')
    await expect(dialog.locator('#work-items-0-quantity')).not.toHaveAttribute('readonly')
    await expect(dialog.getByTestId('work-items-0-teeth-list')).toContainText('16, 26')
    await expect(dialog.getByTestId('work-items-total')).toHaveText('$150')
    await dialog.getByRole('button', { name: 'Create' }).click()

    await expect(page).toHaveURL(/work=new1/)
    expect(store.bodies[0]).toMatchObject({
      items: [{ workCategoryId: 'c1', quantity: 3, chartType: 'ADULT', teeth: ['16', '26'] }],
    })
    await expect(sheet(page)).toContainText('Teeth: 16, 26')
  })

  test("a child's new item starts on the child chart; switching charts asks first", async ({
    page,
  }) => {
    await mockApi(page)
    const dialog = await startNewWork(page, 'p2')
    await dialog.getByRole('combobox', { name: 'Work' }).click()
    await page.getByRole('option', { name: 'Root canal' }).click()
    await dialog.getByTestId('work-items-0-teeth').click()

    const teeth = page.getByRole('dialog', { name: 'Teeth · Root canal' })
    await expect(teeth.getByRole('tab', { name: 'Child' })).toHaveAttribute('aria-selected', 'true')
    await expect(teeth.locator('[data-tooth]')).toHaveCount(20)
    await tooth(teeth, '55').click()

    await teeth.getByRole('tab', { name: 'Adult' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Switch the chart?' })
    await expect(confirm).toContainText('55')
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(teeth.getByRole('tab', { name: 'Child' })).toHaveAttribute('aria-selected', 'true')

    // Mixed keeps the baby tooth: no question.
    await teeth.getByRole('tab', { name: 'Mixed' }).click()
    await expect(teeth.locator('[data-tooth]')).toHaveCount(52)
    await expect(tooth(teeth, '55')).toHaveAttribute('aria-pressed', 'true')
  })

  test('reopening a saved item shows its teeth; a paid work confirms its new total', async ({
    page,
  }) => {
    const store = await mockApi(page)
    await page.goto('/clinic/patients/p1?tab=works&work=w1')

    // Sheet: teeth per item, and one chart for the work where both items share tooth 16.
    await expect(sheet(page)).toContainText('Teeth: 16, 26')
    const legend = sheet(page).getByRole('list', { name: 'Works on the chart' })
    await expect(legend.getByRole('listitem')).toHaveCount(2)
    const overview = sheet(page).getByRole('group', { name: 'Tooth chart of this work' })
    await expect(overview.locator('[data-tooth="16"] clipPath')).toHaveCount(1)
    await sheet(page).getByRole('button', { name: 'Show the teeth of Filling' }).click()
    const readOnly = page.getByRole('dialog', { name: 'Teeth · Filling' })
    await expect(tooth(readOnly, '26')).toHaveAttribute('data-selected', 'true')
    await page.keyboard.press('Escape')

    await sheet(page).getByRole('button', { name: 'Edit work' }).click()
    const edit = page.getByRole('dialog', { name: 'Edit work' })
    await edit.getByTestId('work-items-1-teeth').click()
    const teeth = page.getByRole('dialog', { name: 'Teeth · Filling' })
    await expect(tooth(teeth, '16')).toHaveAttribute('aria-pressed', 'true')
    await expect(tooth(teeth, '26')).toHaveAttribute('aria-pressed', 'true')
    await tooth(teeth, '36').click()
    await teeth.getByRole('button', { name: 'Save teeth' }).click()
    // The quantity is typed, not counted from the teeth.
    await expect(edit.locator('#work-items-1-quantity')).toHaveValue('2')
    await edit.locator('#work-items-1-quantity').fill('3')

    // 200 + 3 × 50 = 350, with 100 paid.
    await edit.getByRole('button', { name: 'Save' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Change the total of a paid work?' })
    await expect(confirm).toContainText('$300')
    await expect(confirm).toContainText('$350')
    await expect(confirm).toContainText('$250')
    await confirm.getByRole('button', { name: 'Save the new total' }).click()

    await expect(sheet(page)).toContainText('Teeth: 16, 26, 36')
    expect(store.bodies.at(-1)).toMatchObject({
      items: [
        { workCategoryId: 'c2', teeth: ['16'] },
        { workCategoryId: 'c1', teeth: ['16', '26', '36'] },
      ],
    })
  })

  test('the patient page colours treated teeth; a tooth lists what was done on it', async ({
    page,
  }) => {
    await mockApi(page)
    await page.goto('/clinic/patients/p1?tab=teeth')

    const card = page
      .getByRole('heading', { name: 'Teeth', level: 2 })
      .locator('xpath=ancestor::*[@data-slot="card"]')
    await expect(card).toContainText('Choose a tooth to see its history.')
    const chart = card.getByRole('group', { name: 'Teeth' })
    await expect(chart.locator('[data-tooth="16"]')).toHaveAttribute('data-selected', 'true')
    await expect(chart.locator('[data-tooth="26"]')).toHaveAttribute('data-selected', 'true')
    await expect(chart.locator('[data-tooth="36"]')).not.toHaveAttribute('data-selected', 'true')

    // Tooth 16: both items of the work (root canal and filling).
    await chart.locator('[data-tooth="16"]').click()
    await expect(chart.locator('[data-tooth="16"]')).toHaveAttribute('aria-pressed', 'true')
    const history = card.getByRole('region', { name: /Tooth 16/ })
    await expect(history).toContainText('Upper right first molar')
    await expect(history.getByRole('link')).toHaveCount(2)
    await expect(history).toContainText('Root canal')
    await expect(history).toContainText('Filling')
    await expect(history).toContainText('Dr. Sami')

    // An untreated tooth has nothing yet; a link opens the work.
    await chart.locator('[data-tooth="11"]').click()
    await expect(card).toContainText('Nothing recorded on this tooth yet.')
    await chart.locator('[data-tooth="26"]').click()
    await card.getByRole('link', { name: /Filling/ }).click()
    // The work opens in this patient's Works tab.
    await expect(page).toHaveURL(/\/clinic\/patients\/p1\?tab=works&work=w1$/)
    await expect(sheet(page).getByRole('heading', { level: 2 })).toContainText('Filling')
  })

  test('works on a phone: the chart scrolls sideways instead of shrinking', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 })
    await mockApi(page)
    const dialog = await startNewWork(page, 'p1')
    await dialog.getByRole('combobox', { name: 'Work' }).click()
    await page.getByRole('option', { name: 'Filling' }).click()
    await dialog.getByTestId('work-items-0-teeth').click()
    const teeth = page.getByRole('dialog', { name: 'Teeth · Filling' })
    const scroller = teeth.locator('svg').first().locator('..')
    expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    await tooth(teeth, '48').scrollIntoViewIfNeeded()
    await tooth(teeth, '48').click()
    await expect(teeth.getByTestId('teeth-selected')).toContainText('48')
  })

  test('work rows on a phone: a labelled card per work', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 })
    await mockApi(page)
    const dialog = await startWorkWithTwoRows(page)

    // No column headers; every input has its visible label.
    await expect(itemHeaders(dialog)).toBeHidden()
    for (const i of [0, 1]) {
      await expect(dialog.locator(`label[for="work-items-${i}-category"]`)).toBeVisible()
      for (const [field, text] of [
        ['quantity', 'Qty'],
        ['price', 'Price (USD)'],
      ]) {
        const label = dialog.locator(`label[for="work-items-${i}-${field}"]`)
        await expect(label).toHaveText(text)
        await expect(label).toBeVisible()
      }
    }

    // Each work and its remove button, then Teeth · Qty · Price on the next line.
    for (const [i, name] of [
      [0, 'Filling'],
      [1, 'Cleaning'],
    ] as const) {
      const [work, qty, price] = await rowBoxes(dialog, i)
      const teeth = (await dialog.getByTestId(`work-items-${i}-teeth`).boundingBox())!
      const remove = (await dialog.getByRole('button', { name: `Remove ${name}` }).boundingBox())!
      expect(qty.y).toBeGreaterThan(work.y + work.height)
      expect(Math.abs(teeth.x - work.x)).toBeLessThan(2)
      expect(qty.x).toBeGreaterThan(teeth.x + teeth.width)
      expect(price.x).toBeGreaterThan(qty.x + qty.width)
      expect(Math.abs(price.y - qty.y)).toBeLessThan(2)
      expect(remove.x).toBeGreaterThan(work.x + work.width)
      expect(remove.y).toBeLessThan(qty.y)
    }
  })

  test('work rows when wide: one line per work, each column under its header', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await mockApi(page)
    const dialog = await startWorkWithTwoRows(page)

    const headers = itemHeaders(dialog)
    await expect(headers).toBeVisible()
    const header = async (name: string) =>
      (await headers.getByText(name, { exact: true }).boundingBox())!
    for (const i of [0, 1]) {
      const [work, qty, price] = await rowBoxes(dialog, i)
      expect(Math.abs(qty.y - work.y)).toBeLessThan(2)
      expect(Math.abs(price.y - work.y)).toBeLessThan(2)
      expect(Math.abs((await header('Work')).x - work.x)).toBeLessThan(2)
      expect(Math.abs((await header('Qty')).x - qty.x)).toBeLessThan(2)
      expect(Math.abs((await header('Price (USD)')).x - price.x)).toBeLessThan(2)
    }
  })

  test('in Arabic the dialog is translated but the chart is never mirrored', async ({ page }) => {
    await mockApi(page)
    await page.goto('/clinic/settings')
    await page.getByRole('radio', { name: 'العربية' }).click()
    await page.goto('/clinic/patients/p1?tab=works&work=w1')

    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    const overview = sheet(page).locator('svg[role="group"]')
    await expect(overview.locator('..')).toHaveAttribute('dir', 'ltr')
    // Patient's right (18) stays on the screen's left.
    const right = await overview.locator('[data-tooth="18"]').boundingBox()
    const left = await overview.locator('[data-tooth="28"]').boundingBox()
    expect(right!.x).toBeLessThan(left!.x)
    await expect(sheet(page)).toContainText('يمين المريض')
    await expect(overview.locator('[data-tooth="16"]')).toHaveAttribute(
      'aria-label',
      /الرحى الأولى/,
    )
  })
})
