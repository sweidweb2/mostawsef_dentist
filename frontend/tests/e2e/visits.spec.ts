import { expect, type Page, type Route, test } from '@playwright/test'

// Pure rules from the shared contract (the app's services pull in Vite env).
import type { Appointment } from '../../../shared/src/appointments'
import type { CreateVisitInput } from '../../../shared/src/visits'
import { balanceOf, itemsTotal, type Work } from '../../../shared/src/works'

/**
 * Appointment visits: the edit dialog lists the appointment's works and opens an "Add work" panel
 * beside the form, to link one of the patient's works or create one, with an optional payment.
 * The API is a stateful fake; the clock is fixed to Tue 2026-12-22 10:00.
 */

const NOW = new Date(2026, 11, 22, 10, 0)
const patient = { id: 'p1', fullName: 'Ahmad Saleh', fileNumber: 'F-0001' }
const doctor = { id: 'd1', name: 'Dr. Rami' }
const otherDoctor = { id: 'd2', name: 'Dr. Lina' }
const categories = [
  {
    id: 'c1',
    name: 'Filling',
    price: 100,
    isActive: true,
    toothSelection: 'NONE' as const,
    quantityMode: 'MANUAL' as const,
    chartColor: null,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'c2',
    name: 'Cleaning',
    price: 30,
    isActive: true,
    toothSelection: 'NONE' as const,
    quantityMode: 'MANUAL' as const,
    chartColor: null,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'c3',
    name: 'Crown',
    price: 200,
    isActive: true,
    toothSelection: 'REQUIRED' as const,
    quantityMode: 'PER_TOOTH' as const,
    chartColor: '#0ea5e9',
    createdAt: '',
    updatedAt: '',
  },
]

function appointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: 'a1',
    date: '2026-12-21',
    startTime: '09:00',
    endTime: '10:00',
    status: 'COMPLETED',
    notes: null,
    patientId: patient.id,
    doctorId: doctor.id,
    patient,
    doctor,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...overrides,
  }
}

function makeWork(id: string, categoryId: string, total: number, paid: number, by = doctor): Work {
  const category = categories.find((c) => c.id === categoryId)!
  const remaining = total - paid
  return {
    id,
    total,
    paid,
    remaining,
    balance: balanceOf(remaining),
    paymentCount: paid > 0 ? 1 : 0,
    patientId: patient.id,
    doctorId: by.id,
    patient,
    doctor: by,
    items: [
      {
        id: `${id}-i0`,
        workCategoryId: category.id,
        workCategory: { id: category.id, name: category.name, chartColor: null },
        chartType: null,
        teeth: [],
        price: total,
        quantity: 1,
        amount: total,
      },
    ],
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
  }
}

type FakeApi = { posts: CreateVisitInput[]; deletes: string[]; linked: Work[] }

async function mockApi(page: Page, appt: Appointment, works: Work[]): Promise<FakeApi> {
  const api: FakeApi = { posts: [], deletes: [], linked: [] }
  let seq = 0

  await page.route('**/api/v1/appointments/lookups/patients*', (route) =>
    route.fulfill({ json: { data: [{ ...patient, phone: null }] } }),
  )
  await page.route('**/api/v1/appointments/lookups/doctors', (route) =>
    route.fulfill({ json: { data: [doctor] } }),
  )
  await page.route(/\/api\/v1\/appointments(\?.*)?$/, (route) =>
    route.fulfill({ json: { data: [appt] } }),
  )
  await page.route(/\/api\/v1\/doctors(\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        data: [{ ...doctor, phone: null, isActive: true, createdAt: '', updatedAt: '' }],
        meta: { page: 1, limit: 100, total: 1 },
      },
    }),
  )
  await page.route(/\/api\/v1\/work-categories(\?.*)?$/, (route) =>
    route.fulfill({
      json: { data: categories, meta: { page: 1, limit: 100, total: categories.length } },
    }),
  )
  // The patient's birth date picks a new item's chart: an adult.
  await page.route(/\/api\/v1\/patients\/p1$/, (route) =>
    route.fulfill({
      json: {
        ...patient,
        phone: null,
        motherName: null,
        dateOfBirth: '1990-05-01',
        bloodType: null,
      },
    }),
  )
  // Filters like the API: the panel asks for the patient's works with the appointment's doctor.
  await page.route(/\/api\/v1\/works(\?.*)?$/, (route) => {
    const query = new URL(route.request().url()).searchParams
    const data = works.filter(
      (w) =>
        w.patientId === query.get('patientId') &&
        (!query.get('doctorId') || w.doctorId === query.get('doctorId')),
    )
    return route.fulfill({ json: { data, meta: { page: 1, limit: 100, total: data.length } } })
  })
  await page.route(/\/api\/v1\/appointments\/a1\/visits(\/[^/?]+)?$/, async (route: Route) => {
    const req = route.request()
    if (req.method() === 'GET') {
      return route.fulfill({ json: { appointmentId: 'a1', works: api.linked } })
    }
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as CreateVisitInput
      api.posts.push(body)
      const paid = body.payment?.amount ?? 0
      const work = body.workId
        ? makeWork(
            body.workId,
            works.find((w) => w.id === body.workId)!.items[0]!.workCategoryId,
            100,
            paid,
          )
        : makeWork(
            `new${++seq}`,
            body.newWork!.items[0]!.workCategoryId,
            itemsTotal(body.newWork!.items),
            paid,
          )
      api.linked.push(work)
      return route.fulfill({ status: 201, json: { work } })
    }
    const workId = new URL(req.url()).pathname.split('/').pop()!
    api.deletes.push(workId)
    api.linked = api.linked.filter((w) => w.id !== workId)
    return route.fulfill({ status: 204, body: '' })
  })
  return api
}

async function openAppointment(page: Page) {
  await page.clock.setFixedTime(NOW)
  await page.goto('/clinic/appointments')
  await page
    .getByTestId('appointments-calendar')
    .getByText('Ahmad Saleh · Dr. Rami', { exact: false })
    .first()
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Edit appointment' })).toBeVisible()
  return dialog
}

test.describe('appointment visits: works of an appointment', () => {
  test('a new work in the narrow panel takes teeth: tooth button, chart, quantity', async ({
    page,
  }) => {
    const api = await mockApi(page, appointment(), [])
    const dialog = await openAppointment(page)
    await dialog.getByRole('button', { name: 'Add work' }).click()
    const panel = dialog.getByRole('region', { name: 'Add work' })

    // A category without teeth: no tooth button.
    await panel.locator('#visit-items-0-category').click()
    await page.getByRole('option', { name: 'Cleaning' }).click()
    await expect(panel.getByTestId('visit-items-0-teeth')).toHaveCount(0)
    // The category keeps a usable width in the narrow panel (its own line).
    const select = await panel.locator('#visit-items-0-category').boundingBox()
    expect(select!.width).toBeGreaterThan(250)

    await panel.locator('#visit-items-0-category').click()
    await page.getByRole('option', { name: 'Crown' }).click()
    await panel.getByTestId('visit-items-0-teeth').click()
    const teeth = page.getByRole('dialog', { name: 'Teeth · Crown' })
    await expect(teeth.getByRole('tab', { name: 'Adult' })).toHaveAttribute('aria-selected', 'true')
    await teeth.locator('[data-tooth="16"]').click()
    await teeth.locator('[data-tooth="46"]').click()
    await teeth.getByRole('button', { name: 'Save teeth' }).click()

    // Back in the panel: the appointment dialog is still open, quantity = teeth.
    await expect(panel.locator('#visit-items-0-quantity')).toHaveValue('2')
    await expect(panel.getByTestId('visit-items-total')).toHaveText('$400')
    await panel.getByRole('button', { name: 'Add work' }).click()
    await expect.poll(() => api.posts.length).toBe(1)
    expect(api.posts[0]).toMatchObject({
      newWork: {
        items: [{ workCategoryId: 'c3', quantity: 2, chartType: 'ADULT', teeth: ['16', '46'] }],
      },
    })
  })

  test('links an existing work with a payment, beside the still-open form', async ({ page }) => {
    const api = await mockApi(page, appointment(), [
      makeWork('w1', 'c1', 100, 0),
      makeWork('w2', 'c2', 30, 0, otherDoctor),
    ])
    const dialog = await openAppointment(page)

    await expect(dialog.getByText('No works added yet.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Add work' }).click()

    const panel = dialog.getByRole('region', { name: 'Add work' })
    await expect(panel).toBeVisible()
    // The appointment form stays open next to the panel.
    await expect(dialog.getByRole('heading', { name: 'Edit appointment' })).toBeVisible()
    await expect(dialog.locator('#appointment-notes')).toBeVisible()
    // Only the dialog's own close button: the panel adds none (no double "x").
    await expect(dialog.getByRole('button', { name: 'Close' })).toHaveCount(1)

    await panel.locator('#visit-work').click()
    // Another doctor's work of this patient is not offered.
    await expect(page.getByRole('option')).toHaveCount(1)
    await page.getByRole('option', { name: /Filling/ }).click()
    await panel.getByText('Take a payment now').click()
    await expect(panel.getByText('Up to $100')).toBeVisible()
    // The payment date defaults to the appointment's day.
    await expect(panel.locator('#visit-paid-at')).toHaveValue('2026-12-21')
    await panel.locator('#visit-amount').fill('40')
    await panel.getByRole('button', { name: 'Add work' }).click()

    await expect(panel).toBeHidden()
    expect(api.posts).toEqual([
      { workId: 'w1', payment: { amount: 40, paidAt: '2026-12-21', notes: null } },
    ])
    await expect(dialog.getByRole('listitem').filter({ hasText: 'Filling' })).toBeVisible()
    // With works linked, the patient and the doctor can't be changed.
    await expect(dialog.getByText('Remove the works first to change the patient.')).toBeVisible()
    await expect(dialog.getByText('Remove the works first to change the doctor.')).toBeVisible()
    await expect(dialog.locator('#appointment-doctor')).toBeDisabled()
  })

  test('creates a new work; the payment is capped at its total', async ({ page }) => {
    const api = await mockApi(page, appointment(), [])
    const dialog = await openAppointment(page)
    await dialog.getByRole('button', { name: 'Add work' }).click()
    const panel = dialog.getByRole('region', { name: 'Add work' })

    // No works to pick: the panel starts on "New work".
    await expect(
      panel.getByText('No other works of this patient with this doctor. Create a new one.'),
    ).toBeVisible()
    // The doctor is the appointment's and can't be changed here.
    await expect(panel.locator('#visit-doctor')).toHaveValue('Dr. Rami')
    await expect(panel.locator('#visit-doctor')).toBeDisabled()
    await panel.locator('#visit-items-0-category').click()
    await page.getByRole('option', { name: 'Filling' }).click()
    await expect(panel.locator('#visit-items-0-price')).toHaveValue('100')
    await expect(panel.getByTestId('visit-items-total')).toHaveText('$100')
    await panel.getByText('Take a payment now').click()
    await panel.locator('#visit-amount').fill('150')
    await panel.getByRole('button', { name: 'Add work' }).click()
    await expect(panel.getByText('At most $100')).toBeVisible()
    expect(api.posts).toHaveLength(0)

    await panel.locator('#visit-amount').fill('50')
    await panel.getByRole('button', { name: 'Add work' }).click()
    await expect(panel).toBeHidden()
    expect(api.posts).toEqual([
      {
        newWork: {
          items: [{ workCategoryId: 'c1', price: 100, quantity: 1, chartType: null, teeth: [] }],
        },
        payment: { amount: 50, paidAt: '2026-12-21', notes: null },
      },
    ])
  })

  test('removes a work from the appointment', async ({ page }) => {
    const api = await mockApi(page, appointment(), [])
    api.linked.push(makeWork('w1', 'c2', 30, 30))
    const dialog = await openAppointment(page)

    await dialog.getByRole('button', { name: 'Remove Cleaning from this appointment' }).click()
    await expect(dialog.getByText('No works added yet.')).toBeVisible()
    expect(api.deletes).toEqual(['w1'])
  })

  test('deleting a work in Works also removes it from its appointment', async ({ page }) => {
    const work = makeWork('w1', 'c2', 30, 0)
    const api = await mockApi(page, appointment(), [work])
    api.linked.push(work)
    let works = [work]
    // The Works page: every work (the appointment panel's own queries go to the mock above).
    await page.route(/\/api\/v1\/works(\?.*)?$/, (route) =>
      new URL(route.request().url()).searchParams.get('patientId')
        ? route.fallback()
        : route.fulfill({
            json: { data: works, meta: { page: 1, limit: 20, total: works.length } },
          }),
    )
    await page.route(/\/api\/v1\/works\/w1(\/payments)?(\?.*)?$/, (route) => {
      const req = route.request()
      if (req.method() === 'DELETE') {
        // Like the server: the work goes, and so do its links to appointments.
        works = []
        api.linked = []
        return route.fulfill({ status: 204, body: '' })
      }
      return req.url().includes('/payments')
        ? route.fulfill({ json: { data: [], meta: { page: 1, limit: 20, total: 0 } } })
        : route.fulfill({ json: work })
    })

    const dialog = await openAppointment(page)
    await expect(
      dialog.getByRole('button', { name: 'Remove Cleaning from this appointment' }),
    ).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()

    const nav = page.getByRole('navigation', { name: 'Clinic' })
    await nav.getByRole('link', { name: 'Works' }).click()
    await page.locator('table tbody tr').first().click()
    await page.getByRole('button', { name: 'Edit work' }).click()
    const edit = page.getByRole('dialog', { name: 'Edit work' })
    await edit.getByRole('button', { name: 'Delete' }).click()
    await edit.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(edit).toBeHidden()

    await nav.getByRole('link', { name: 'Appointments' }).click()
    await page
      .getByTestId('appointments-calendar')
      .getByText('Ahmad Saleh · Dr. Rami', { exact: false })
      .first()
      .click()
    await expect(page.getByRole('dialog').getByText('No works added yet.')).toBeVisible()
  })

  test('a cancelled appointment takes no works', async ({ page }) => {
    await mockApi(page, appointment({ status: 'CANCELLED' }), [])
    const dialog = await openAppointment(page)

    await expect(dialog.getByRole('button', { name: 'Add work' })).toBeDisabled()
    await expect(
      dialog.getByText('Works can only be added to a pending or completed appointment.'),
    ).toBeVisible()
  })

  test('Arabic: the panel is translated and sits at the inline end', async ({ page }) => {
    await mockApi(page, appointment(), [makeWork('w1', 'c1', 100, 0)])
    await page.clock.setFixedTime(NOW)
    await page.goto('/clinic/settings')
    await page.getByRole('radio', { name: 'العربية' }).click()
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await page.goto('/clinic/appointments')
    await page
      .getByTestId('appointments-calendar')
      .getByText('Ahmad Saleh', { exact: false })
      .first()
      .click()

    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'إضافة عمل' }).click()
    const panel = dialog.getByRole('region', { name: 'إضافة عمل' })
    await expect(panel.getByRole('tab', { name: 'عمل موجود' })).toBeVisible()

    // RTL: the form is on the right, the panel beside it on the left.
    const form = await dialog.locator('#appointment-notes').boundingBox()
    const side = await panel.boundingBox()
    expect(form && side && side.x + side.width <= form.x + 1).toBe(true)
  })
})
