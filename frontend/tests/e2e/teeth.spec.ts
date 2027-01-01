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
    // Each tooth's treatments for the tooltip, newest work first.
    const treatments: Record<string, { latest: unknown[]; total: number }> = {}
    for (const w of own) {
      for (const i of w.items) {
        for (const code of i.teeth) {
          const entry = (treatments[code] ??= { latest: [], total: 0 })
          entry.total += 1
          if (entry.latest.length < 5) {
            entry.latest.push({
              workItemId: i.id,
              workId: w.id,
              workCategory: { id: i.workCategory.id, name: i.workCategory.name },
              addedOn: i.addedOn,
              doctor: w.doctor,
            })
          }
        }
      }
    }
    return route.fulfill({ json: { patientId, teeth, treatments } })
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

  test('one chart for the work: a tooth, then its works; the quantity stays typed', async ({
    page,
  }) => {
    const store = await mockApi(page)
    const dialog = await startNewWork(page, 'p1')

    // No work picked yet: nothing to put teeth on.
    await expect(dialog.getByTestId('work-items-teeth')).toBeDisabled()
    await dialog.getByRole('combobox', { name: 'Work' }).click()
    await page.getByRole('option', { name: 'Filling' }).click()
    await dialog.locator('#work-items-0-quantity').fill('3')

    await dialog.getByTestId('work-items-teeth').click()
    const teeth = page.getByRole('dialog', { name: 'Teeth of this work' })
    // No birth date: the adult chart. Nothing chosen yet: the box says what to do.
    await expect(teeth.getByRole('tab', { name: 'Adult' })).toHaveAttribute('aria-selected', 'true')
    await expect(teeth).toContainText('Click a tooth on the chart to choose the works done on it.')

    // A tooth, then the works done on it.
    await tooth(teeth, '16').click()
    await expect(teeth.getByRole('heading', { name: 'Works done on tooth 16' })).toBeVisible()
    await expect(teeth).toContainText('Upper right first molar')
    await teeth.getByRole('checkbox', { name: 'Filling' }).click()
    await tooth(teeth, '26').focus()
    await page.keyboard.press('Enter')
    await teeth.getByRole('checkbox', { name: 'Filling' }).click()
    await expect(tooth(teeth, '16')).toHaveAttribute('data-selected', 'true')
    await expect(tooth(teeth, '26')).toHaveAttribute('data-selected', 'true')
    // The box sums up each work's teeth, and points out a different count than its quantity.
    await expect(teeth.getByRole('list', { name: 'Works on the chart' })).toContainText('16, 26')
    await expect(teeth).toContainText('Teeth: 2 · quantity: 3')
    await teeth.getByRole('button', { name: 'Save teeth' }).click()
    await expect(teeth).toHaveCount(0)

    // Back in the form: the quantity is kept (teeth never change it), with the same warning.
    await expect(dialog.locator('#work-items-0-quantity')).toHaveValue('3')
    await expect(dialog.getByTestId('work-items-0-teeth-list')).toContainText('16, 26')
    await expect(dialog.getByTestId('work-items-0-teeth-mismatch')).toHaveText(
      'Teeth: 2 · quantity: 3',
    )
    await expect(dialog.getByTestId('work-items-total')).toHaveText('$150')
    // A matching quantity: no warning.
    await dialog.locator('#work-items-0-quantity').fill('2')
    await expect(dialog.getByTestId('work-items-0-teeth-mismatch')).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Create' }).click()

    await expect(page).toHaveURL(/work=new1/)
    expect(store.bodies[0]).toMatchObject({
      items: [{ workCategoryId: 'c1', quantity: 2, chartType: 'ADULT', teeth: ['16', '26'] }],
    })
    await expect(sheet(page)).toContainText('Teeth: 16, 26')
  })

  test("a child's work starts on the child chart; another chart keeps ticked teeth (mixed)", async ({
    page,
  }) => {
    const store = await mockApi(page)
    const dialog = await startNewWork(page, 'p2')
    await dialog.getByRole('combobox', { name: 'Work' }).click()
    await page.getByRole('option', { name: 'Root canal' }).click()
    await dialog.getByTestId('work-items-teeth').click()

    const teeth = page.getByRole('dialog', { name: 'Teeth of this work' })
    await expect(teeth.getByRole('tab', { name: 'Child' })).toHaveAttribute('aria-selected', 'true')
    await expect(teeth.locator('[data-tooth]')).toHaveCount(20)
    await tooth(teeth, '55').click()
    await teeth.getByRole('checkbox', { name: 'Root canal' }).click()

    // The adult chart would hide the baby tooth: both sets are shown instead.
    await teeth.getByRole('tab', { name: 'Adult' }).click()
    await expect(teeth.getByRole('tab', { name: 'Mixed' })).toHaveAttribute('aria-selected', 'true')
    await expect(teeth).toContainText('Some teeth are on the other chart')
    await expect(teeth.locator('[data-tooth]')).toHaveCount(52)
    await expect(tooth(teeth, '55')).toHaveAttribute('data-selected', 'true')
    // An adult tooth too: the item's chart follows from its teeth (both: mixed).
    await tooth(teeth, '16').click()
    await teeth.getByRole('checkbox', { name: 'Root canal' }).click()
    await teeth.getByRole('button', { name: 'Save teeth' }).click()
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(page).toHaveURL(/work=new1/)
    expect(store.bodies[0]).toMatchObject({
      items: [{ workCategoryId: 'c2', chartType: 'MIXED', teeth: ['16', '55'] }],
    })
  })

  test('reopening a work shows each tooth with its works; a paid work confirms its new total', async ({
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
    await edit.getByTestId('work-items-teeth').click()
    const teeth = page.getByRole('dialog', { name: 'Teeth of this work' })
    // Tooth 16 has both works; 26 only the filling.
    await tooth(teeth, '16').click()
    await expect(teeth.getByRole('checkbox', { name: 'Root canal' })).toBeChecked()
    await expect(teeth.getByRole('checkbox', { name: 'Filling' })).toBeChecked()
    await tooth(teeth, '26').click()
    await expect(teeth.getByRole('checkbox', { name: 'Root canal' })).not.toBeChecked()
    await tooth(teeth, '36').click()
    await teeth.getByRole('checkbox', { name: 'Filling' }).click()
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

    const teethCard = page
      .getByRole('heading', { name: 'Teeth', level: 2 })
      .locator('xpath=ancestor::*[@data-slot="card"]')
    await expect(teethCard).toContainText('Choose a tooth to see its history.')
    const chart = teethCard.getByRole('group', { name: 'Teeth' })
    await expect(chart.locator('[data-tooth="16"]')).toHaveAttribute('data-selected', 'true')
    await expect(chart.locator('[data-tooth="26"]')).toHaveAttribute('data-selected', 'true')
    await expect(chart.locator('[data-tooth="36"]')).not.toHaveAttribute('data-selected', 'true')

    // Pointing at a treated tooth shows its treatments; leaving hides them.
    const card = page.getByRole('tooltip')
    await chart.locator('[data-tooth="16"]').hover()
    await expect(card).toContainText('16 · Upper right first molar')
    await expect(card).toContainText('Root canal')
    await expect(card).toContainText('Filling')
    await expect(card).toContainText('Dr. Sami')
    await chart.locator('[data-tooth="11"]').hover()
    await expect(card).toHaveCount(0)
    // Keyboard focus shows it too.
    await chart.locator('[data-tooth="26"]').focus()
    await expect(card).toContainText('Filling')
    await chart.locator('[data-tooth="26"]').blur()
    await expect(card).toHaveCount(0)

    // Tooth 16: both items of the work (root canal and filling).
    await chart.locator('[data-tooth="16"]').click()
    await expect(chart.locator('[data-tooth="16"]')).toHaveAttribute('aria-pressed', 'true')
    const history = teethCard.getByRole('region', { name: /Tooth 16/ })
    await expect(history).toContainText('Upper right first molar')
    await expect(history.getByRole('link')).toHaveCount(2)
    await expect(history).toContainText('Root canal')
    await expect(history).toContainText('Filling')
    await expect(history).toContainText('Dr. Sami')

    // An untreated tooth has nothing yet; a link opens the work.
    await chart.locator('[data-tooth="11"]').click()
    await expect(teethCard).toContainText('Nothing recorded on this tooth yet.')
    await chart.locator('[data-tooth="26"]').click()
    await teethCard.getByRole('link', { name: /Filling/ }).click()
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
    await dialog.getByTestId('work-items-teeth').click()
    const teeth = page.getByRole('dialog', { name: 'Teeth of this work' })
    const scroller = teeth.locator('svg').first().locator('..')
    expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    await tooth(teeth, '48').scrollIntoViewIfNeeded()
    await tooth(teeth, '48').click()
    await teeth.getByRole('checkbox', { name: 'Filling' }).click()
    await expect(tooth(teeth, '48')).toHaveAttribute('data-selected', 'true')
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

    // Each work and its remove button, then Qty · Price on the next line.
    for (const [i, name] of [
      [0, 'Filling'],
      [1, 'Cleaning'],
    ] as const) {
      const [work, qty, price] = await rowBoxes(dialog, i)
      const remove = (await dialog.getByRole('button', { name: `Remove ${name}` }).boundingBox())!
      expect(qty.y).toBeGreaterThan(work.y + work.height)
      expect(Math.abs(qty.x - work.x)).toBeLessThan(2)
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

    // The work's chart: its box and texts in Arabic, the chart itself left-to-right.
    await sheet(page).getByRole('button', { name: 'تعديل العمل' }).click()
    await page.getByTestId('work-items-teeth').click()
    const chart = page.getByRole('dialog', { name: 'أسنان هذا العمل' })
    await chart.locator('[data-tooth="16"]').click()
    await expect(chart.getByRole('heading', { name: 'الأعمال على السن 16' })).toBeVisible()
    await expect(chart.locator('svg[role="group"]').locator('..')).toHaveAttribute('dir', 'ltr')
    const right16 = await chart.locator('[data-tooth="18"]').boundingBox()
    const left16 = await chart.locator('[data-tooth="28"]').boundingBox()
    expect(right16!.x).toBeLessThan(left16!.x)
    await page.keyboard.press('Escape')

    // The patient chart's tooltip, in Arabic.
    await page.goto('/clinic/patients/p1?tab=teeth')
    await page.locator('[data-tooth="16"]').first().hover()
    await expect(page.getByRole('tooltip')).toContainText('الرحى الأولى')
  })
})
