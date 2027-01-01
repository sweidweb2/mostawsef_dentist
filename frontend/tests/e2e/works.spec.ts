import { expect, type Page, type Route, test } from '@playwright/test'

// The pure money rules come from the shared contract (the app's services pull in Vite env).
import {
  balanceOf,
  itemsTotal,
  type Payment,
  paymentChangeRefusal,
  type PaymentInput,
  type PaymentRefusal,
  type PaymentUpdate,
  type Work,
} from '../../../shared/src/works'
import { confirmHoldToDelete } from './helpers/holdToDelete'

/**
 * Clinic works (public), on the patient page: the works list → the chosen work with payment
 * CRUD → work CRUD.
 * The API is a stateful fake that applies the same money rules as the server; clock fixed.
 */

const NOW = new Date(2026, 11, 22, 10, 0)
const TODAY = '2026-12-22'

const patients = {
  p1: { id: 'p1', fullName: 'Lina Haddad', fileNumber: 'F-001', phone: null },
  p2: { id: 'p2', fullName: 'Omar Khaled', fileNumber: 'F-002', phone: null },
}
const doctor = { id: 'd1', name: 'Dr. Sami' }
const categories = [
  {
    id: 'c1',
    name: 'Filling',
    price: 100,
    isActive: true,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'c2',
    name: 'Cleaning',
    price: 30.5,
    isActive: true,
    createdAt: '',
    updatedAt: '',
  },
]

type Store = { works: Work[]; payments: Payment[] }

/** The server's 409 messages (backend works.service). */
const REFUSAL_MESSAGES: Record<PaymentRefusal, string> = {
  'exceeds-remaining': 'The payment is more than what is left to pay on this work',
  'exceeds-refund-due': 'The refund is more than what was paid above the total of this work',
  'below-refunded':
    'The refunds already given back need this payment. Lower or delete the refunds first.',
  'refund-before-payment': "A refund can't be dated before the work's first payment",
}

type ItemInput = { workCategoryId: string; price: number; quantity: number }

/** A work of one category at `total` (quantity 1). */
function makeWork(
  id: string,
  patient: keyof typeof patients,
  categoryId: string,
  total: number,
  paid: number,
): Work {
  return workOf(id, patient, [{ workCategoryId: categoryId, price: total, quantity: 1 }], paid)
}

/** A work with these items; its total is their sum, like the API computes it. */
function workOf(
  id: string,
  patient: keyof typeof patients,
  items: ItemInput[],
  paid: number,
  paymentCount = paid > 0 ? 1 : 0,
): Work {
  const total = itemsTotal(items)
  const remaining = Math.round((total - paid) * 100) / 100
  return {
    id,
    total,
    paid,
    remaining,
    balance: balanceOf(remaining),
    paymentCount,
    appointmentCount: 0,
    patientId: patient,
    doctorId: doctor.id,
    patient: {
      id: patient,
      fullName: patients[patient].fullName,
      fileNumber: patients[patient].fileNumber,
    },
    doctor,
    items: items.map((item, i) => {
      const category = categories.find((c) => c.id === item.workCategoryId) ?? categories[0]!
      return {
        id: `${id}-i${i}`,
        workCategoryId: category.id,
        workCategory: { id: category.id, name: category.name },
        chartType: null,
        teeth: [],
        addedOn: '2026-01-01',
        price: item.price,
        quantity: item.quantity,
        amount: itemsTotal([item]),
      }
    }),
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  }
}

function seed(): Store {
  return {
    works: [
      makeWork('w1', 'p1', 'c1', 100, 60), // due 40
      makeWork('w2', 'p2', 'c2', 50, 80), // refund 30
      makeWork('w3', 'p2', 'c1', 20, 20), // settled
    ],
    payments: [
      {
        id: 'pay1',
        workId: 'w1',
        type: 'PAYMENT',
        amount: 60,
        paidAt: '2026-12-01',
        notes: 'Cash',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'pay2',
        workId: 'w2',
        type: 'PAYMENT',
        amount: 80,
        paidAt: '2026-12-02',
        notes: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'pay3',
        workId: 'w3',
        type: 'PAYMENT',
        amount: 20,
        paidAt: '2026-12-03',
        notes: null,
        createdAt: '',
        updatedAt: '',
      },
    ],
  }
}

const pageOf = <T>(rows: T[], url: URL) => {
  const page = Number(url.searchParams.get('page') ?? 1)
  const limit = Number(url.searchParams.get('limit') ?? 20)
  return {
    data: rows.slice((page - 1) * limit, page * limit),
    meta: { page, limit, total: rows.length },
  }
}

/** Recomputes a work's cached totals from its payments, like the API's transaction does. */
function sync(store: Store, workId: string): Work {
  const index = store.works.findIndex((w) => w.id === workId)
  const work = store.works[index]!
  // Net paid: money received minus money refunded.
  const paidCents = store.payments
    .filter((p) => p.workId === workId)
    .reduce((sum, p) => sum + (p.type === 'REFUND' ? -1 : 1) * Math.round(p.amount * 100), 0)
  const paid = paidCents / 100
  const count = store.payments.filter((p) => p.workId === workId).length
  const updated = workOf(work.id, work.patientId as 'p1', work.items, paid, count)
  store.works[index] = updated
  return updated
}

type MockOptions = {
  /** The doctors list (default: Dr. Sami, active). */
  doctors?: Array<{ id: string; name: string; isActive: boolean }>
  /** Price-list entries deactivated in Settings. */
  inactiveCategoryIds?: string[]
}

async function mockWorksApi(page: Page, options: MockOptions = {}) {
  const store = seed()
  let nextId = 1
  const doctors = options.doctors ?? [{ ...doctor, isActive: true }]
  const priceList = categories.map((c) => ({
    ...c,
    isActive: !options.inactiveCategoryIds?.includes(c.id),
  }))

  // Anything else the patient page asks for: an empty list. Registered first, so the routes
  // below win.
  await page.route('**/api/v1/**', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { data: [], meta: { page: 1, limit: 20, total: 0 } } })
      : route.fallback(),
  )
  await page.route(/\/api\/v1\/patients\/(p\d)(\?.*)?$/, (route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop() as keyof typeof patients
    return route.fulfill({
      json: {
        ...patients[id],
        motherName: null,
        dateOfBirth: null,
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
        // Like the API: summed from the patient's works.
        balance: store.works
          .filter((w) => w.patientId === id)
          .reduce(
            (sum, w) => ({
              due: sum.due + Math.max(0, w.remaining),
              refund: sum.refund + Math.max(0, -w.remaining),
            }),
            { due: 0, refund: 0 },
          ),
      },
    })
  })
  await page.route(/\/api\/v1\/doctors(\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        data: doctors.map((d) => ({ ...d, phone: null, createdAt: '', updatedAt: '' })),
        meta: { page: 1, limit: 100, total: doctors.length },
      },
    }),
  )
  await page.route(/\/api\/v1\/work-categories(\?.*)?$/, (route) =>
    route.fulfill({
      json: { data: priceList, meta: { page: 1, limit: 100, total: priceList.length } },
    }),
  )
  await page.route(/\/api\/v1\/appointments\/lookups\/patients(\?.*)?$/, (route) =>
    route.fulfill({ json: { data: Object.values(patients) } }),
  )

  await page.route(/\/api\/v1\/works(\/.*)?(\?.*)?$/, async (route: Route) => {
    const req = route.request()
    const url = new URL(req.url())
    const [, , , workId, sub, paymentId] = url.pathname.split('/').filter(Boolean)
    const method = req.method()
    const body = () => req.postDataJSON() as Record<string, unknown>

    if (!workId) {
      if (method === 'POST') {
        const input = body() as { patientId: 'p1'; items: ItemInput[] }
        const work = workOf(`new${nextId++}`, input.patientId, input.items, 0)
        store.works.unshift(work)
        return route.fulfill({ status: 201, json: work })
      }
      const patientId = url.searchParams.get('patientId')
      const balance = url.searchParams.get('balance')
      const rows = store.works.filter(
        (w) => (!patientId || w.patientId === patientId) && (!balance || w.balance === balance),
      )
      return route.fulfill({ json: pageOf(rows, url) })
    }

    const work = store.works.find((w) => w.id === workId)
    if (!work)
      return route.fulfill({
        status: 404,
        json: { code: 'WORK_NOT_FOUND', message: 'Work not found' },
      })

    if (sub === 'timeline') return route.fulfill({ json: { workId, days: [] } })
    if (sub !== 'payments') {
      if (method === 'DELETE') {
        store.works = store.works.filter((w) => w.id !== workId)
        store.payments = store.payments.filter((p) => p.workId !== workId)
        return route.fulfill({ status: 204 })
      }
      if (method === 'PATCH') {
        const input = body() as { items?: ItemInput[] }
        if (input.items) {
          const index = store.works.indexOf(work)
          store.works[index] = workOf(work.id, work.patientId as 'p1', input.items, work.paid)
        }
        return route.fulfill({ json: sync(store, work.id) })
      }
      return route.fulfill({ json: work })
    }

    if (method === 'GET') {
      return route.fulfill({
        json: pageOf(
          store.payments.filter((p) => p.workId === workId),
          url,
        ),
      })
    }
    // The same rule as the server, with the server's 409.
    const refused = (
      change: Omit<Parameters<typeof paymentChangeRefusal>[0], 'total' | 'paid' | 'refunded'>,
    ) => {
      const refunded = store.payments
        .filter((p) => p.workId === workId && p.type === 'REFUND')
        .reduce((sum, p) => sum + p.amount, 0)
      const reason = paymentChangeRefusal({
        total: work.total,
        paid: work.paid,
        refunded,
        ...change,
      })
      return reason
        ? route.fulfill({ status: 409, json: { code: reason, message: REFUSAL_MESSAGES[reason] } })
        : null
    }

    if (method === 'POST') {
      const input = body() as PaymentInput
      const refusal = refused({ type: input.type, previousAmount: 0, nextAmount: input.amount })
      if (refusal) return refusal
      const payment: Payment = {
        id: `pay-new${nextId++}`,
        workId,
        ...input,
        createdAt: '',
        updatedAt: '',
      }
      store.payments.unshift(payment)
      return route.fulfill({ status: 201, json: { payment, work: sync(store, workId) } })
    }
    const payment = store.payments.find((p) => p.id === paymentId)!
    if (method === 'PATCH') {
      const input = body() as PaymentUpdate
      const refusal = refused({
        type: payment.type,
        previousAmount: payment.amount,
        nextAmount: input.amount ?? payment.amount,
      })
      if (refusal) return refusal
      Object.assign(payment, input)
      return route.fulfill({ json: { payment, work: sync(store, workId) } })
    }
    const refusal = refused({ type: payment.type, previousAmount: payment.amount, nextAmount: 0 })
    if (refusal) return refusal
    store.payments = store.payments.filter((p) => p.id !== paymentId)
    return route.fulfill({ json: { payment: null, work: sync(store, workId) } })
  })

  return store
}

/** The patient's works list (one button per work) and the chosen work's body card. */
const list = (page: Page) =>
  page.getByRole('list', { name: 'Works of this patient' }).getByRole('button')
const body = (page: Page) =>
  page.locator('[data-slot="card"]', { has: page.locator('#work-body-title') })

/** Opens the chosen work's Payments tab (the body opens on its items). */
async function showPayments(page: Page) {
  const tab = body(page).getByRole('tab', { name: 'Payments' })
  await tab.click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
}

/** A patient's Works tab, optionally with one work chosen. */
async function openWorks(page: Page, patientId: keyof typeof patients, workId?: string) {
  await page.goto(`/clinic/patients/${patientId}?tab=works${workId ? `&work=${workId}` : ''}`)
  await expect(list(page).first()).toBeVisible()
}

test.describe('clinic: works on the patient page', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(NOW)
  })

  test('the old works page is gone: its links land on patients, and the bar has no Works', async ({
    page,
  }) => {
    await mockWorksApi(page)
    await page.goto('/clinic/works?work=w1')
    await expect(page).toHaveURL(/\/clinic\/patients$/)
    const nav = page.getByRole('navigation', { name: 'Clinic' })
    await expect(nav.getByRole('link')).toHaveText([
      'Appointments',
      'Patients',
      'Accounting',
      'Analytics',
      'Settings',
    ])
  })

  test('payments are capped at what is left and update the work and the list', async ({ page }) => {
    await mockWorksApi(page)
    await openWorks(page, 'p1')

    // Only this patient's works; the first is shown.
    await expect(list(page)).toHaveCount(1)
    await expect(list(page).first()).toHaveAttribute('data-balance', 'due')
    await expect(body(page)).toContainText('Filling')
    await showPayments(page)
    await expect(body(page)).toContainText('Up to $40')
    await expect(body(page).getByRole('list', { name: 'Payments of this work' })).toContainText(
      'Cash',
    )

    const add = body(page).getByRole('form', { name: 'Add payment' })
    const amount = add.getByLabel('Amount (USD)')

    // More than what is left: refused before reaching the server.
    await amount.fill('40.01')
    await add.getByRole('button', { name: 'Add payment' }).click()
    await expect(add).toContainText('At most $40')

    // A date in the future is refused too.
    await amount.fill('15')
    await add.getByLabel('Date').fill('2026-12-25')
    await add.getByRole('button', { name: 'Add payment' }).click()
    await expect(add).toContainText('Date cannot be in the future')

    await add.getByLabel('Date').fill(TODAY)
    await add.getByRole('button', { name: 'Add payment' }).click()
    await expect(body(page)).toContainText('Up to $25')
    const payments = body(page).getByRole('list', { name: 'Payments of this work' })
    await expect(payments.getByRole('listitem')).toHaveCount(2)
    await expect(list(page).first()).toContainText('To pay $25')

    // Paying the rest settles the work: no more payment form.
    await body(page)
      .getByRole('form', { name: 'Add payment' })
      .getByLabel('Amount (USD)')
      .fill('25')
    await body(page)
      .getByRole('form', { name: 'Add payment' })
      .getByRole('button', { name: 'Add payment' })
      .click()
    await expect(body(page)).toContainText('Fully paid')
    await expect(body(page).getByRole('form', { name: 'Add payment' })).toHaveCount(0)
    await expect(list(page).first()).toHaveAttribute('data-balance', 'settled')

    // Lowering a payment opens the balance again.
    await payments
      .getByRole('button', { name: /^Edit payment of/ })
      .first()
      .click()
    const edit = body(page).getByRole('form', { name: 'Edit payment' })
    await edit.getByLabel('Amount (USD)').fill('5')
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(body(page)).toContainText('Up to $20')

    // Deleting one too.
    await payments
      .getByRole('button', { name: /^Delete payment of/ })
      .first()
      .click()
    await payments.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(payments.getByRole('listitem')).toHaveCount(2)
  })

  test('deletes the chosen work from its body after typing the word and holding the button', async ({
    page,
  }) => {
    await mockWorksApi(page)
    await openWorks(page, 'p2', 'w2')
    await expect(list(page)).toHaveCount(2)

    await body(page).getByRole('button', { name: 'Delete work' }).click()
    const dialog = page.getByRole('alertdialog', { name: 'Delete this work?' })
    await expect(dialog).toContainText('Its payments are deleted too: 1 · $80 received')
    await expect(dialog).toContainText('Days already settled with the doctor will show as changed.')
    // Cancel keeps it, and the typed word is gone next time.
    await dialog.getByLabel('Type “delete” to confirm').fill('delete')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await body(page).getByRole('button', { name: 'Delete work' }).click()
    await expect(dialog.getByLabel('Type “delete” to confirm')).toHaveValue('')

    const deleted = page.waitForRequest((req) => req.method() === 'DELETE')
    await confirmHoldToDelete(dialog, 'Delete work')
    // It carries what the dialog showed (the API refuses if the payments changed since).
    expect(new URL((await deleted).url()).search).toBe('?payments=1&cents=8000')
    await expect(dialog).toBeHidden()
    await expect(list(page)).toHaveCount(1)
    await expect(page).not.toHaveURL(/work=w2/)
  })

  test('in Arabic the works tab is translated, the list at the right', async ({ page }) => {
    await mockWorksApi(page)
    await page.goto('/clinic/settings')
    await page.getByRole('radio', { name: 'العربية' }).click()
    await page.goto('/clinic/patients/p1?tab=works')

    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    const works = page.getByRole('list', { name: 'أعمال هذا المريض' }).getByRole('button')
    await expect(works.first()).toContainText('للدفع')
    await expect(body(page)).toContainText('الدفعات')
    await expect(body(page)).toContainText('$40')
    const listBox = await works.first().boundingBox()
    const bodyBox = await body(page).boundingBox()
    expect(listBox!.x).toBeGreaterThan(bodyBox!.x)

    // The delete confirmation asks for the Arabic word.
    await body(page).getByRole('button', { name: 'حذف العمل' }).click()
    const dialog = page.getByRole('alertdialog', { name: 'حذف هذا العمل؟' })
    const hold = dialog.getByRole('button', { name: 'حذف العمل' })
    await dialog.getByLabel('اكتب «حذف» للتأكيد').fill('delete')
    await expect(hold).toBeDisabled()
    await dialog.getByLabel('اكتب «حذف» للتأكيد').fill('حذف')
    await expect(hold).toBeEnabled()
    await expect(dialog).toContainText('الآن اضغط على الزر مطوّلًا حتى يمتلئ.')
  })

  test('a refund work records the refund it owes, capped at what was overpaid', async ({
    page,
  }) => {
    await mockWorksApi(page)
    await openWorks(page, 'p2', 'w2')
    const w2 = list(page).filter({ hasText: 'Cleaning' })

    await showPayments(page)
    await expect(body(page)).toContainText('Refund due')
    await expect(body(page)).toContainText('Paid $30 more than the total')
    await expect(body(page).getByRole('form', { name: 'Add payment' })).toHaveCount(0)

    // The refund form starts at the full amount owed back, and can't go above it.
    const refund = body(page).getByRole('form', { name: 'Record refund' })
    await expect(refund.getByLabel('Refund (USD)')).toHaveValue('30')
    await expect(refund).toContainText('Up to $30')
    await refund.getByLabel('Refund (USD)').fill('30.01')
    await refund.getByRole('button', { name: 'Record refund' }).click()
    await expect(refund).toContainText('At most $30')

    await refund.getByLabel('Refund (USD)').fill('30')
    await refund.getByLabel('Notes (optional)').fill('Cash back')
    await refund.getByRole('button', { name: 'Record refund' }).click()

    // Settled; both rows stay in the history, the refund shown as money going back.
    await expect(body(page)).toContainText('Fully paid')
    await expect(body(page).getByRole('form', { name: 'Record refund' })).toHaveCount(0)
    const payments = body(page).getByRole('list', { name: 'Payments of this work' })
    await expect(payments.getByRole('listitem')).toHaveCount(2)
    await expect(payments.getByRole('listitem').first()).toContainText('−$30')
    await expect(payments.getByRole('listitem').first()).toContainText('Refund')
    await expect(payments.getByRole('listitem').first()).toContainText('Cash back')
    await expect(w2).toHaveAttribute('data-balance', 'settled')

    // The original payment can't drop below what was already refunded.
    await payments
      .getByRole('button', { name: /^Delete payment of/ })
      .last()
      .click()
    await payments.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(page.getByText(/refunds already given back need this payment/)).toBeVisible()
    await expect(payments.getByRole('listitem')).toHaveCount(2)

    // Deleting it would take its payment rows with it (not its net paid): the confirmation says so.
    await body(page).getByRole('button', { name: 'Edit work' }).click()
    const edit = page.getByRole('dialog', { name: 'Edit work' })
    await edit.getByRole('button', { name: 'Delete' }).click()
    const deleting = page.getByRole('alertdialog', { name: 'Delete this work?' })
    await expect(deleting).toContainText('Its payments are deleted too: 2')
    await deleting.getByRole('button', { name: 'Cancel' }).click()
    await edit.getByRole('button', { name: 'Cancel' }).click()

    // Deleting the refund (a mistake) brings the refund due back.
    await payments
      .getByRole('button', { name: /^Delete payment of/ })
      .first()
      .click()
    await payments.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(body(page)).toContainText('Paid $30 more than the total')
    await expect(w2).toHaveAttribute('data-balance', 'refund')
  })

  test('creates a work at the list price, then lowering its total below paid turns it blue', async ({
    page,
  }) => {
    await mockWorksApi(page)
    await openWorks(page, 'p1')
    await page.getByRole('button', { name: 'New work' }).click()

    const dialog = page.getByRole('dialog', { name: 'New work' })
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog).toContainText('Choose a work')

    await dialog.getByRole('combobox', { name: 'Work' }).click()
    await page.getByRole('option', { name: 'Cleaning' }).click()
    await expect(dialog.locator('#work-items-0-price')).toHaveValue('30.5')
    await expect(dialog.getByTestId('work-items-total')).toHaveText('$30.50')
    await dialog.getByRole('combobox', { name: 'Doctor' }).click()
    await page.getByRole('option', { name: 'Dr. Sami' }).click()
    await dialog.getByRole('button', { name: 'Create' }).click()

    // The new work is chosen and shown.
    await expect(page).toHaveURL(/work=new1/)
    await expect(body(page)).toContainText('Cleaning')
    await showPayments(page)
    const add = body(page).getByRole('form', { name: 'Add payment' })
    await add.getByLabel('Amount (USD)').fill('30.5')
    await add.getByRole('button', { name: 'Add payment' }).click()
    await expect(body(page)).toContainText('Fully paid')

    await body(page).getByRole('button', { name: 'Edit work' }).click()
    const edit = page.getByRole('dialog', { name: 'Edit work' })
    await edit.locator('#work-items-0-price').fill('20')
    await expect(edit).toContainText('The difference becomes a refund')
    // A work with payments can be deleted too (after a confirmation that says what goes).
    await expect(edit.getByRole('button', { name: 'Delete' })).toBeVisible()
    await edit.getByRole('button', { name: 'Save' }).click()
    // Money was taken: the new total and what it leaves are shown before saving.
    const confirm = page.getByRole('alertdialog', { name: 'Change the total of a paid work?' })
    await expect(confirm).toContainText('$30.50')
    await expect(confirm).toContainText('$20')
    await expect(confirm).toContainText('Refund due')
    await confirm.getByRole('button', { name: 'Save the new total' }).click()

    await expect(body(page)).toContainText('Refund due')
    await expect(body(page)).toContainText('$10.50')
    await expect(list(page).filter({ hasText: 'Cleaning' })).toHaveAttribute(
      'data-balance',
      'refund',
    )
  })

  test('inactive doctors and works are not offered for a new work; an old work keeps its own', async ({
    page,
  }) => {
    // Dr. Sami and Filling were deactivated in Settings after w1 (Filling, Dr. Sami) was recorded.
    await mockWorksApi(page, {
      doctors: [
        { ...doctor, isActive: false },
        { id: 'd2', name: 'Dr. Hana', isActive: true },
      ],
      inactiveCategoryIds: ['c1'],
    })
    await openWorks(page, 'p1')

    await page.getByRole('button', { name: 'New work' }).click()
    const create = page.getByRole('dialog', { name: 'New work' })
    await create.getByRole('combobox', { name: 'Doctor' }).click()
    await expect(page.getByRole('option')).toHaveText(['Dr. Hana'])
    await page.getByRole('option', { name: 'Dr. Hana' }).click()
    await create.getByRole('combobox', { name: 'Work' }).click()
    await expect(page.getByRole('option')).toHaveText(['Cleaning'])
    await page.getByRole('option', { name: 'Cleaning' }).click()
    await create.getByRole('button', { name: 'Cancel' }).click()
    await expect(create).toBeHidden()

    // The old work still shows, and may keep, its inactive doctor and work.
    await body(page).getByRole('button', { name: 'Edit work' }).click()
    const edit = page.getByRole('dialog', { name: 'Edit work' })
    await expect(edit.getByRole('combobox', { name: 'Doctor' })).toContainText('Dr. Sami')
    await expect(edit.getByRole('combobox', { name: 'Work' })).toContainText('Filling')
    await edit.getByRole('combobox', { name: 'Work' }).click()
    await expect(page.getByRole('option')).toHaveText(['Filling', 'Cleaning'])
    await page.getByRole('option', { name: 'Filling' }).click()
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit).toBeHidden()
  })

  test('a work with several works and quantities totals their amounts', async ({ page }) => {
    const posts: unknown[] = []
    page.on('request', (req) => {
      if (req.method() === 'POST' && /\/api\/v1\/works$/.test(req.url())) {
        posts.push(req.postDataJSON())
      }
    })
    await mockWorksApi(page)
    await openWorks(page, 'p1')
    await page.getByRole('button', { name: 'New work' }).click()
    const dialog = page.getByRole('dialog', { name: 'New work' })

    await dialog.getByRole('combobox', { name: 'Doctor' }).click()
    await page.getByRole('option', { name: 'Dr. Sami' }).click()

    await dialog.locator('#work-items-0-category').click()
    await page.getByRole('option', { name: 'Filling' }).click()
    await dialog.locator('#work-items-0-quantity').fill('2')
    await dialog.getByRole('button', { name: 'Add another work' }).click()
    await dialog.locator('#work-items-1-category').click()
    // A category already on the record isn't offered again.
    await expect(page.getByRole('option')).toHaveCount(1)
    await page.getByRole('option', { name: 'Cleaning' }).click()
    // A discount: the unit price can differ from the list.
    await dialog.locator('#work-items-1-price').fill('25')
    await expect(dialog.getByTestId('work-items-total')).toHaveText('$225')
    // Both categories are used: nothing more to add.
    await expect(dialog.getByRole('button', { name: 'Add another work' })).toBeDisabled()

    await dialog.locator('#work-items-1-quantity').fill('0')
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog).toContainText('Quantity must be a whole number from 1 to 100')
    await dialog.locator('#work-items-1-quantity').fill('1')
    await dialog.getByRole('button', { name: 'Create' }).click()

    await expect(page).toHaveURL(/work=new1/)
    expect(posts).toEqual([
      {
        patientId: 'p1',
        doctorId: 'd1',
        items: [
          // Teeth are always sent (none here): what the form shows is what is saved.
          { workCategoryId: 'c1', price: 100, quantity: 2, chartType: null, teeth: [] },
          { workCategoryId: 'c2', price: 25, quantity: 1, chartType: null, teeth: [] },
        ],
      },
    ])
    await expect(
      body(page).getByRole('heading', { name: /Filling\W*×2\W*\+ Cleaning/ }),
    ).toBeVisible()
    await expect(body(page)).toContainText('$225')
  })
})

test.describe('clinic: payments due on the patient overview', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(NOW)
  })

  const due = (page: Page) => page.getByRole('region', { name: 'Payments due' })

  test('one work owing: its form is open, capped at what is left, and paying it all hides it', async ({
    page,
  }) => {
    const store = await mockWorksApi(page)
    await page.goto('/clinic/patients/p1')

    await expect(due(page)).toContainText('Works left to pay: 1')
    await expect(due(page)).toContainText('Owes $40')
    // On the patient page only the badge is coloured: this card and the main info card (which
    // knows the patient owes) keep the plain card background. The patients table tints rows.
    const plainCard = await page.evaluate(() => {
      const probe = document.createElement('div')
      probe.className = 'bg-card'
      document.body.append(probe)
      const color = getComputedStyle(probe).backgroundColor
      probe.remove()
      return color
    })
    await expect(due(page)).toHaveCSS('background-color', plainCard)
    const mainInfo = page.locator('[data-slot="card"][data-balance="due"]')
    await expect(mainInfo).toHaveCSS('background-color', plainCard)
    const row = due(page).locator('[data-work="w1"]')
    await expect(row).toContainText('Filling')
    await expect(row).toContainText('Left $40 of $100')
    await expect(row.getByRole('button', { name: 'Record a payment for Filling' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )

    const add = row.getByRole('form', { name: 'Add payment' })
    const amount = add.getByLabel('Amount (USD)')
    // Nothing, more than what is left, or a future date: refused before reaching the server.
    await add.getByRole('button', { name: 'Add payment' }).click()
    await expect(add).toContainText('Amount is required')
    await amount.fill('40.01')
    await add.getByRole('button', { name: 'Add payment' }).click()
    await expect(add).toContainText('At most $40')
    await amount.fill('15')
    await add.getByLabel('Date').fill('2026-12-25')
    await add.getByRole('button', { name: 'Add payment' }).click()
    await expect(add).toContainText('Date cannot be in the future')
    expect(store.payments.filter((p) => p.workId === 'w1')).toHaveLength(1)

    await add.getByLabel('Date').fill(TODAY)
    await add.getByRole('button', { name: 'Add payment' }).click()
    await expect(row).toContainText('Left $25 of $100')
    await expect(due(page)).toContainText('Owes $25')
    // A fresh form, with the new limit.
    await expect(row.getByRole('form', { name: 'Add payment' })).toContainText('Up to $25')
    await expect(row.getByLabel('Amount (USD)')).toHaveValue('')
    expect(store.payments.filter((p) => p.workId === 'w1')).toHaveLength(2)

    await row.getByLabel('Amount (USD)').fill('25')
    await row.getByRole('button', { name: 'Add payment' }).click()
    // Fully paid: nothing owed any more, so the section goes away.
    await expect(due(page)).toHaveCount(0)
    expect(store.works.find((w) => w.id === 'w1')?.balance).toBe('settled')
  })

  test('several works owing: each opens its own form; a link opens the work', async ({ page }) => {
    const store = await mockWorksApi(page)
    store.works.push(makeWork('w4', 'p1', 'c2', 30.5, 0))
    await page.goto('/clinic/patients/p1')

    await expect(due(page)).toContainText('Works left to pay: 2')
    await expect(due(page)).toContainText('Owes $70.50')
    await expect(due(page).getByRole('form')).toHaveCount(0)

    const cleaning = due(page).locator('[data-work="w4"]')
    await cleaning.getByRole('button', { name: 'Record a payment for Cleaning' }).click()
    await expect(due(page).getByRole('form')).toHaveCount(1)
    await expect(cleaning.getByRole('form', { name: 'Add payment' })).toContainText('Up to $30.50')
    await cleaning.getByRole('button', { name: 'Cancel' }).click()
    await expect(due(page).getByRole('form')).toHaveCount(0)

    await due(page).getByRole('link', { name: 'Open Filling in Works' }).click()
    await expect(page).toHaveURL(/\/clinic\/patients\/p1\?tab=works&work=w1$/)
    await expect(body(page).getByRole('heading', { level: 2 })).toContainText('Filling')
  })

  test('nothing owed (a refund due and a settled work): no section', async ({ page }) => {
    await mockWorksApi(page)
    await page.goto('/clinic/patients/p2')
    await expect(page.getByRole('heading', { level: 1, name: /Omar Khaled/ })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Visit summary' })).toBeVisible()
    await expect(due(page)).toHaveCount(0)
  })

  test('in Arabic the section is translated', async ({ page }) => {
    await mockWorksApi(page)
    await page.goto('/clinic/settings')
    await page.getByRole('radio', { name: 'العربية' }).click()
    await page.goto('/clinic/patients/p1')
    const section = page.getByRole('region', { name: 'دفعات مستحقة' })
    // Amounts are isolated left-to-right inside the Arabic sentence.
    await expect(section).toContainText(/المتبقي ⁦\$40⁩ من ⁦\$100⁩/)
    await expect(section.getByRole('button', { name: 'تسجيل دفعة لـ Filling' })).toBeVisible()
  })
})
