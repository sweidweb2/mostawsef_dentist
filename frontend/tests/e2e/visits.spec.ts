import { expect, type Page, type Route, test } from '@playwright/test'

// Pure rules from the shared contract (the app's services pull in Vite env).
import type { Appointment } from '../../../shared/src/appointments'
import type { AppointmentWork, CreateVisitInput } from '../../../shared/src/visits'
import { balanceOf, itemsTotal, type Work, type WorkItemInput } from '../../../shared/src/works'
import { confirmHoldToDelete } from './helpers/holdToDelete'
import { openSection, sidePanel } from './helpers/sidePanel'

/**
 * Appointment visits: the side panel lists the appointment's works and opens steps beside the
 * form: "Add work" links one of the patient's works or creates the visit's own work (a second one
 * only as a separate work, confirmed); each work opens its edit step (add items, delete it with its
 * payments); Payments lists the appointment's owing works. The API is a stateful fake; the clock is
 * fixed to Tue 2026-12-22 10:00.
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
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'c2',
    name: 'Cleaning',
    price: 30,
    isActive: true,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'c3',
    name: 'Crown',
    price: 200,
    isActive: true,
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
    appointmentCount: 0,
    patientId: patient.id,
    doctorId: by.id,
    patient,
    doctor: by,
    items: [
      {
        id: `${id}-i0`,
        workCategoryId: category.id,
        workCategory: { id: category.id, name: category.name },
        chartType: null,
        teeth: [],
        addedOn: '2026-12-01',
        price: total,
        quantity: 1,
        amount: total,
      },
    ],
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
  }
}

/** The work with these items (new ones done today), its totals recomputed like the API. */
function withItems(work: Work, items: WorkItemInput[]): Work {
  const total = itemsTotal(items)
  const remaining = Math.round((total - work.paid) * 100) / 100
  return {
    ...work,
    total,
    remaining,
    balance: balanceOf(remaining),
    items: items.map((item, i) => {
      const category = categories.find((c) => c.id === item.workCategoryId)!
      const kept = work.items.find((it) => it.workCategoryId === item.workCategoryId)
      return {
        id: kept?.id ?? `${work.id}-i${i}`,
        workCategoryId: category.id,
        workCategory: { id: category.id, name: category.name },
        chartType: item.chartType ?? null,
        teeth: item.teeth ?? [],
        addedOn: kept?.addedOn ?? '2026-12-22',
        price: item.price,
        quantity: item.quantity,
        amount: itemsTotal([item]),
      }
    }),
  }
}

/** A work as the appointment lists it. */
const linkedWork = (work: Work, createdHere = false): AppointmentWork => ({
  ...work,
  appointmentCount: work.appointmentCount + 1,
  createdHere,
})

type FakeApi = {
  posts: CreateVisitInput[]
  deletes: string[]
  linked: AppointmentWork[]
  payments: { workId: string; amount: number; paidAt: string }[]
  patches: { workId: string; items: WorkItemInput[] }[]
  /** `DELETE /works/:id` calls: the id and what the confirmation showed. */
  workDeletes: { workId: string; payments: string | null; cents: string | null }[]
}

async function mockApi(page: Page, appt: Appointment, works: Work[]): Promise<FakeApi> {
  const api: FakeApi = {
    posts: [],
    deletes: [],
    linked: [],
    payments: [],
    patches: [],
    workDeletes: [],
  }
  let seq = 0
  /** Writes a work's new copy wherever it is listed (the patient's works, the appointment's). */
  const store = (work: Work) => {
    const at = works.findIndex((w) => w.id === work.id)
    if (at >= 0) works[at] = work
    api.linked = api.linked.map((w) =>
      w.id === work.id ? { ...work, createdHere: w.createdHere } : w,
    )
  }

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
  // Filters like the API: the panel asks for the patient's works with the appointment's doctor,
  // and the Payments section for the patient's works still owing.
  await page.route(/\/api\/v1\/works(\?.*)?$/, (route) => {
    const query = new URL(route.request().url()).searchParams
    const data = works.filter(
      (w) =>
        w.patientId === query.get('patientId') &&
        (!query.get('doctorId') || w.doctorId === query.get('doctorId')) &&
        (!query.get('balance') || w.balance === query.get('balance')),
    )
    return route.fulfill({ json: { data, meta: { page: 1, limit: 100, total: data.length } } })
  })
  // A payment on a work: the work takes it.
  await page.route(/\/api\/v1\/works\/([^/?]+)\/payments$/, (route) => {
    const workId = new URL(route.request().url()).pathname.split('/').at(-2)!
    const input = route.request().postDataJSON() as { amount: number; paidAt: string }
    api.payments.push({ workId, amount: input.amount, paidAt: input.paidAt })
    const before = [...works, ...api.linked].find((w) => w.id === workId)!
    const paid = before.paid + input.amount
    const remaining = Math.round((before.total - paid) * 100) / 100
    const work: Work = {
      ...before,
      paid,
      remaining,
      balance: balanceOf(remaining),
      paymentCount: before.paymentCount + 1,
    }
    store(work)
    return route.fulfill({ status: 201, json: { payment: null, work } })
  })
  // Edit (items) and delete of one work.
  await page.route(/\/api\/v1\/works\/([^/?]+)(\?.*)?$/, (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const workId = url.pathname.split('/').pop()!
    const before = [...works, ...api.linked].find((w) => w.id === workId)
    if (!before) return route.fallback()
    if (req.method() === 'PATCH') {
      const { items } = req.postDataJSON() as { items: WorkItemInput[] }
      api.patches.push({ workId, items })
      const work = withItems(before, items)
      store(work)
      return route.fulfill({ json: work })
    }
    if (req.method() === 'DELETE') {
      api.workDeletes.push({
        workId,
        payments: url.searchParams.get('payments'),
        cents: url.searchParams.get('cents'),
      })
      works.splice(0, works.length, ...works.filter((w) => w.id !== workId))
      api.linked = api.linked.filter((w) => w.id !== workId)
      return route.fulfill({ status: 204, body: '' })
    }
    return route.fulfill({ json: before })
  })
  await page.route(/\/api\/v1\/appointments\/a1\/visits(\/[^/?]+)?$/, async (route: Route) => {
    const req = route.request()
    if (req.method() === 'GET') {
      return route.fulfill({ json: { appointmentId: 'a1', works: api.linked } })
    }
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as CreateVisitInput
      api.posts.push(body)
      if (body.workId) {
        const work = linkedWork(works.find((w) => w.id === body.workId)!)
        api.linked.push(work)
        return route.fulfill({ status: 201, json: { work } })
      }
      // Like the API: one work of the visit's own, a second only as a separate work.
      if (api.linked.some((w) => w.createdHere) && !body.separate) {
        return route.fulfill({
          status: 409,
          json: { code: 'VISIT_WORK_EXISTS', message: 'This appointment already has its own work' },
        })
      }
      const created = withItems(
        makeWork(`new${++seq}`, body.newWork!.items[0]!.workCategoryId, 0, 0),
        body.newWork!.items,
      )
      const work = linkedWork(created, true)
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
  await page.goto('/clinic/appointments/d1')
  await page
    .getByTestId('appointments-calendar')
    .getByText('Ahmad Saleh · Dr. Rami', { exact: false })
    .first()
    .click()
  const dialog = sidePanel(page)
  await expect(dialog.getByRole('heading', { name: 'Ahmad Saleh' })).toBeVisible()
  // The works section, from the panel's icon bar.
  await openSection(dialog, 'Works in this appointment')
  return dialog
}

test.describe('appointment visits: works of an appointment', () => {
  test('a new work in the panel takes teeth on a big chart covering the calendar', async ({
    page,
  }) => {
    const api = await mockApi(page, appointment(), [])
    const dialog = await openAppointment(page)
    await dialog.getByRole('button', { name: 'Add work' }).click()
    const panel = dialog.getByRole('region', { name: 'Add work' })

    await panel.locator('#visit-items-0-category').click()
    await page.getByRole('option', { name: 'Crown' }).click()
    // The category keeps a usable width in the narrow panel (its own line).
    const select = await panel.locator('#visit-items-0-category').boundingBox()
    expect(select!.width).toBeGreaterThan(250)
    await panel.locator('#visit-items-0-quantity').fill('2')
    await panel.getByTestId('visit-items-teeth').click()

    // The chart covers the calendar, its size; the side panel stays beside it, still usable.
    const overlay = page.getByTestId('work-teeth-overlay')
    await expect(overlay.getByRole('heading', { name: 'Teeth of this work' })).toBeVisible()
    const calendar = (await page.getByTestId('appointments-calendar').boundingBox())!
    const box = (await overlay.boundingBox())!
    expect(Math.abs(box.x - calendar.x)).toBeLessThan(2)
    expect(Math.abs(box.width - calendar.width)).toBeLessThan(2)
    expect(Math.abs(box.height - calendar.height)).toBeLessThan(2)
    await expect(panel).toBeVisible()

    await expect(overlay.getByRole('tab', { name: 'Adult' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    for (const code of ['16', '46']) {
      await overlay.locator(`[data-tooth="${code}"]`).click()
      await overlay.getByRole('checkbox', { name: 'Crown' }).click()
    }
    await overlay.getByRole('button', { name: 'Save teeth' }).click()
    await expect(overlay).toHaveCount(0)

    // Back on the "Add work" step: the typed quantity is kept (it equals the teeth: no warning).
    await expect(panel.locator('#visit-items-0-quantity')).toHaveValue('2')
    await expect(panel.getByTestId('visit-items-0-teeth-mismatch')).toHaveCount(0)
    await expect(panel.getByTestId('visit-items-total')).toHaveText('$400')
    await panel.getByRole('button', { name: 'Add work' }).click()
    await expect.poll(() => api.posts.length).toBe(1)
    expect(api.posts[0]).toMatchObject({
      newWork: {
        items: [{ workCategoryId: 'c3', quantity: 2, chartType: 'ADULT', teeth: ['16', '46'] }],
      },
    })
  })

  test('the chart over the calendar closes with its ✕ or Escape, asking first about changes', async ({
    page,
  }) => {
    await mockApi(page, appointment(), [])
    const dialog = await openAppointment(page)
    await dialog.getByRole('button', { name: 'Add work' }).click()
    const panel = dialog.getByRole('region', { name: 'Add work' })
    await panel.locator('#visit-items-0-category').click()
    await page.getByRole('option', { name: 'Filling' }).click()

    const overlay = page.getByTestId('work-teeth-overlay')
    // Nothing changed: Escape closes it at once, and only it (the panel stays on its step).
    await panel.getByTestId('visit-items-teeth').click()
    await expect(overlay).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(overlay).toHaveCount(0)
    await expect(panel).toBeVisible()

    // A tooth ticked: ✕ asks; Cancel keeps it, Discard closes it.
    await panel.getByTestId('visit-items-teeth').click()
    await overlay.locator('[data-tooth="11"]').click()
    await overlay.getByRole('checkbox', { name: 'Filling' }).click()
    await overlay.getByRole('button', { name: 'Close' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' })
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(overlay.locator('[data-tooth="11"]')).toHaveAttribute('data-selected', 'true')
    await overlay.getByRole('button', { name: 'Close' }).click()
    await confirm.getByRole('button', { name: 'Discard changes' }).click()
    await expect(overlay).toHaveCount(0)
    await expect(panel.getByTestId('visit-items-0-teeth-list')).toHaveCount(0)
  })

  test('links an existing work, then returns to the appointment', async ({ page }) => {
    const api = await mockApi(page, appointment(), [
      makeWork('w1', 'c1', 100, 0),
      makeWork('w2', 'c2', 30, 0, otherDoctor),
    ])
    const dialog = await openAppointment(page)

    await expect(dialog.getByText('No works added yet.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Add work' }).click()

    const panel = dialog.getByRole('region', { name: 'Add work' })
    await expect(panel).toBeVisible()
    // A step of the side panel: the appointment form waits underneath, the step has a back button.
    await expect(dialog.locator('#appointment-notes')).toBeHidden()
    await expect(panel.getByRole('button', { name: 'Back' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Close' })).toHaveCount(1)

    await panel.locator('#visit-work').click()
    // Another doctor's work of this patient is not offered.
    await expect(page.getByRole('option')).toHaveCount(1)
    await page.getByRole('option', { name: /Filling/ }).click()
    // Payments are no longer taken here: they have their own section.
    await expect(panel.getByText('Take a payment now')).toHaveCount(0)
    await panel.getByRole('button', { name: 'Add work' }).click()

    await expect(panel).toBeHidden()
    await expect(dialog.getByRole('heading', { name: 'Ahmad Saleh' })).toBeVisible()
    expect(api.posts).toEqual([{ workId: 'w1' }])
    await expect(dialog.getByRole('listitem').filter({ hasText: 'Filling' })).toBeVisible()
    // With works linked, the patient and the doctor can't be changed.
    await openSection(dialog, 'Patient')
    await expect(dialog.getByText('Remove the works first to change the patient.')).toBeVisible()
    await openSection(dialog, 'Time and doctor')
    await expect(dialog.getByText('Remove the works first to change the doctor.')).toBeVisible()
    await expect(dialog.locator('#appointment-doctor')).toBeDisabled()
  })

  test('creates a new work for the doctor; going back with a choice asks first', async ({
    page,
  }) => {
    const api = await mockApi(page, appointment(), [])
    const dialog = await openAppointment(page)
    await dialog.getByRole('button', { name: 'Add work' }).click()
    const panel = dialog.getByRole('region', { name: 'Add work' })

    // No works to pick: the panel starts on "New work".
    await expect(
      panel.getByText('No other works of this patient with this doctor. Create a new one.'),
    ).toBeVisible()
    // The patient and the doctor are the appointment's: shown, not chosen.
    await expect(panel.getByText('For Ahmad Saleh · Dr. Rami')).toBeVisible()
    await expect(panel.locator('#visit-doctor')).toHaveCount(0)
    await panel.locator('#visit-items-0-category').click()
    await page.getByRole('option', { name: 'Filling' }).click()
    await expect(panel.locator('#visit-items-0-price')).toHaveValue('100')
    await expect(panel.getByTestId('visit-items-total')).toHaveText('$100')

    // Going back with a choice made asks first; Cancel stays on the step.
    await panel.getByRole('button', { name: 'Back' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' })
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(panel.locator('#visit-items-0-price')).toHaveValue('100')

    await panel.getByRole('button', { name: 'Add work' }).click()
    await expect(panel).toBeHidden()
    expect(api.posts).toEqual([
      {
        newWork: {
          items: [{ workCategoryId: 'c1', price: 100, quantity: 1, chartType: null, teeth: [] }],
        },
        separate: false,
      },
    ])
    // It is the visit's own work: more items go on it from now on.
    await expect(dialog.getByText("This visit's work", { exact: true })).toBeVisible()
    await expect(
      dialog.getByRole('button', { name: "Add items to this visit's work" }),
    ).toBeVisible()
  })

  test("adds items to the visit's own work in its edit step", async ({ page }) => {
    const api = await mockApi(page, appointment(), [])
    api.linked.push(linkedWork(makeWork('w1', 'c1', 100, 0), true))
    const dialog = await openAppointment(page)

    await dialog.getByRole('button', { name: "Add items to this visit's work" }).click()
    const step = dialog.getByRole('region', { name: 'Edit work' })
    await expect(step.getByText('For Ahmad Saleh · Dr. Rami')).toBeVisible()
    await step.getByRole('button', { name: 'Add another work' }).click()
    await step.locator('#edit-work-items-1-category').click()
    await page.getByRole('option', { name: 'Cleaning' }).click()
    await step.getByRole('button', { name: 'Save' }).click()

    await expect(step).toBeHidden()
    expect(api.patches).toEqual([
      {
        workId: 'w1',
        items: [
          expect.objectContaining({ workCategoryId: 'c1', price: 100 }),
          expect.objectContaining({ workCategoryId: 'c2', price: 30 }),
        ],
      },
    ])
    // The list shows the saved work at once (patched from the answer).
    await expect(dialog.getByRole('listitem').filter({ hasText: 'Cleaning' })).toBeVisible()
    await expect(dialog.getByRole('listitem').filter({ hasText: '$130' })).toBeVisible()
  })

  test('a second new work of the visit is a separate work, confirmed first', async ({ page }) => {
    const api = await mockApi(page, appointment(), [])
    api.linked.push(linkedWork(makeWork('w1', 'c1', 100, 0), true))
    const dialog = await openAppointment(page)

    await dialog.getByRole('button', { name: 'Add work' }).click()
    const panel = dialog.getByRole('region', { name: 'Add work' })
    await panel.getByRole('tab', { name: 'Separate work' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Create a separate work?' })
    // Cancel keeps the link tab.
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(panel.locator('#visit-items-0-category')).toHaveCount(0)

    await panel.getByRole('tab', { name: 'Separate work' }).click()
    await confirm.getByRole('button', { name: 'Create a separate work' }).click()
    await panel.locator('#visit-items-0-category').click()
    await page.getByRole('option', { name: 'Cleaning' }).click()
    await panel.getByRole('button', { name: 'Add work' }).click()
    await expect(panel).toBeHidden()
    expect(api.posts).toEqual([{ newWork: { items: [expect.anything()] }, separate: true }])
    await expect(dialog.getByRole('listitem').filter({ hasText: 'Cleaning' })).toBeVisible()
  })

  test('deleting a work from the appointment says what goes with it, payments included', async ({
    page,
  }) => {
    const api = await mockApi(page, appointment(), [])
    // Paid $40, and also linked to one other appointment.
    api.linked.push({ ...linkedWork(makeWork('w1', 'c1', 100, 40)), appointmentCount: 2 })
    const dialog = await openAppointment(page)

    await dialog.getByRole('button', { name: 'Edit Filling' }).click()
    const step = dialog.getByRole('region', { name: 'Edit work' })
    await step.getByRole('button', { name: 'Delete' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Delete this work?' })
    await expect(confirm).toContainText('Its payments are deleted too: 1 · $40 received')
    await expect(confirm).toContainText('It is removed from its appointments: 2')
    await expect(confirm).toContainText(
      'Days already settled with the doctor will show as changed.',
    )
    await confirmHoldToDelete(confirm, 'Delete work')

    await expect(step).toBeHidden()
    await expect(dialog.getByText('No works added yet.')).toBeVisible()
    // The delete carries what the confirmation showed (the API refuses if it changed).
    expect(api.workDeletes).toEqual([{ workId: 'w1', payments: '1', cents: '4000' }])
  })

  test("Payments: its own icon takes the appointment's works' payments; locked once nothing is due", async ({
    page,
  }) => {
    // Another owing work of the patient that isn't in this appointment is paid from their page.
    const api = await mockApi(page, appointment(), [makeWork('w9', 'c1', 500, 0)])
    api.linked.push(
      linkedWork(makeWork('w1', 'c1', 100, 40), true),
      linkedWork(makeWork('w2', 'c2', 30, 0)),
      linkedWork(makeWork('w3', 'c3', 200, 200)),
    )
    const dialog = await openAppointment(page)

    // The last icon, after Works.
    const tabs = dialog.getByRole('tablist', { name: 'Appointment sections' }).getByRole('tab')
    await expect(tabs).toHaveCount(4)
    await expect(tabs.nth(3)).toHaveText('Payments')
    await openSection(dialog, 'Payments')
    const section = dialog.locator('#appointment-section-payments')
    await expect(section).toContainText('Works left to pay: 2 · $90 in all')
    await expect(section).toContainText('$60 left of $100')
    // Fully paid works, and works outside the appointment, are not listed.
    await expect(section.getByRole('listitem')).toHaveCount(2)

    // A payment opens as a step of the panel, capped at what is left.
    await section.getByRole('button', { name: 'Record a payment for Filling' }).click()
    const step = dialog.getByRole('region', { name: 'Record payment' })
    await expect(step).toContainText('Filling · $60 left to pay')
    await step.locator('#payment-new-amount').fill('70')
    await step.getByRole('button', { name: 'Add payment' }).click()
    await expect(step.getByText('At most $60')).toBeVisible()
    await step.locator('#payment-new-amount').fill('60')
    await step.getByRole('button', { name: 'Add payment' }).click()
    await expect(step).toBeHidden()
    expect(api.payments).toEqual([{ workId: 'w1', amount: 60, paidAt: '2026-12-22' }])
    await expect(section.getByRole('listitem')).toHaveCount(1)

    // The last one paid: the section says so, and its icon locks once left.
    await section.getByRole('button', { name: 'Record a payment for Cleaning' }).click()
    await step.locator('#payment-new-amount').fill('30')
    await step.getByRole('button', { name: 'Add payment' }).click()
    await expect(section).toContainText("Nothing left to pay on this appointment's works.")
    await openSection(dialog, 'Time and doctor')
    await expect(dialog.getByRole('tab', { name: 'Payments' })).toBeDisabled()
  })

  test("Payments is locked when the appointment's works owe nothing", async ({ page }) => {
    const api = await mockApi(page, appointment(), [makeWork('w9', 'c1', 100, 0)])
    api.linked.push(linkedWork(makeWork('w1', 'c1', 100, 100)))
    const dialog = await openAppointment(page)
    const payments = dialog.getByRole('tab', { name: 'Payments' })
    await expect(payments).toBeDisabled()
    await expect(payments).toHaveAttribute(
      'title',
      "Payments · Nothing left to pay on this appointment's works.",
    )
  })

  test('removes a work from the appointment', async ({ page }) => {
    const api = await mockApi(page, appointment(), [])
    api.linked.push(linkedWork(makeWork('w1', 'c2', 30, 30)))
    const dialog = await openAppointment(page)

    await dialog.getByRole('button', { name: 'Remove Cleaning from this appointment' }).click()
    await expect(dialog.getByText('No works added yet.')).toBeVisible()
    expect(api.deletes).toEqual(['w1'])
  })

  test("deleting a work on the patient's page also removes it from its appointment", async ({
    page,
  }) => {
    const work = makeWork('w1', 'c2', 30, 0)
    const api = await mockApi(page, appointment(), [work])
    api.linked.push(linkedWork(work))
    let works = [work]
    // The patient's works (the panel and the patient page), emptied by the delete below.
    await page.route(/\/api\/v1\/works(\?.*)?$/, (route) =>
      route.fulfill({ json: { data: works, meta: { page: 1, limit: 20, total: works.length } } }),
    )
    await page.route(/\/api\/v1\/works\/w1(\/payments|\/timeline)?(\?.*)?$/, (route) => {
      const req = route.request()
      if (req.method() === 'DELETE') {
        // Like the server: the work goes, and so do its links to appointments.
        works = []
        api.linked = []
        return route.fulfill({ status: 204, body: '' })
      }
      if (req.url().includes('/timeline')) {
        return route.fulfill({ json: { workId: 'w1', days: [] } })
      }
      return req.url().includes('/payments')
        ? route.fulfill({ json: { data: [], meta: { page: 1, limit: 20, total: 0 } } })
        : route.fulfill({ json: work })
    })

    const dialog = await openAppointment(page)
    await expect(
      dialog.getByRole('button', { name: 'Remove Cleaning from this appointment' }),
    ).toBeVisible()
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(dialog).toBeHidden()

    const nav = page.getByRole('navigation', { name: 'Clinic' })
    await page.goto('/clinic/patients/p1?tab=works&work=w1')
    await page.getByRole('button', { name: 'Edit work' }).click()
    const edit = page.getByRole('dialog', { name: 'Edit work' })
    await edit.getByRole('button', { name: 'Delete' }).click()
    await confirmHoldToDelete(
      page.getByRole('alertdialog', { name: 'Delete this work?' }),
      'Delete work',
    )
    await expect(edit).toBeHidden()

    // Appointments reopens the calendar it was left on (Dr. Rami's).
    await nav.getByRole('link', { name: 'Appointments' }).click()
    await expect(page).toHaveURL(/\/clinic\/appointments\/d1$/)
    await page
      .getByTestId('appointments-calendar')
      .getByText('Ahmad Saleh · Dr. Rami', { exact: false })
      .first()
      .click()
    await openSection(sidePanel(page), 'Works in this appointment')
    await expect(sidePanel(page).getByText('No works added yet.')).toBeVisible()
  })

  test('a cancelled appointment takes no works', async ({ page }) => {
    await mockApi(page, appointment({ status: 'CANCELLED' }), [])
    const dialog = await openAppointment(page)

    await expect(dialog.getByRole('button', { name: 'Add work' })).toBeDisabled()
    await expect(
      dialog.getByText('Works can only be added to a pending or completed appointment.'),
    ).toBeVisible()
  })

  test('Arabic: the step is translated, goes back, and the panel stays on the right', async ({
    page,
  }) => {
    await mockApi(page, appointment(), [makeWork('w1', 'c1', 100, 0)])
    await page.clock.setFixedTime(NOW)
    await page.goto('/clinic/settings')
    await page.getByRole('radio', { name: 'العربية' }).click()
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await page.goto('/clinic/appointments/d1')
    await page
      .getByTestId('appointments-calendar')
      .getByText('Ahmad Saleh', { exact: false })
      .first()
      .click()

    const dialog = sidePanel(page, 'تفاصيل التقويم')
    await openSection(dialog, 'الأعمال في هذا الموعد')
    await dialog.getByRole('button', { name: 'إضافة عمل' }).click()
    const panel = dialog.getByRole('region', { name: 'إضافة عمل' })
    await expect(panel.getByRole('tab', { name: 'عمل موجود' })).toBeVisible()

    // The clinic keeps the side panel on the physical right in Arabic too.
    const side = (await dialog.boundingBox())!
    const cal = (await page.getByTestId('appointments-calendar').boundingBox())!
    expect(side.x).toBeGreaterThanOrEqual(cal.x + cal.width - 1)

    // Back returns to the appointment.
    await panel.getByRole('button', { name: 'رجوع' }).click()
    await expect(panel).toBeHidden()
    await expect(dialog.getByRole('button', { name: 'إضافة عمل' })).toBeVisible()
  })
})
