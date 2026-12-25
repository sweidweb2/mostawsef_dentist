import { expect, type Locator, type Page, type Route, test } from '@playwright/test'

import { resolveStatus } from '../../src/features/clinic/appointments/status'
import type { Appointment, AppointmentStatus } from '../../src/services/appointments'
import { birthDatePicker, pickBirthDate } from './helpers/birthDate'

/**
 * Appointments calendar (clinic, public): create / edit / drag / resize / delete, all optimistic.
 * The API is a stateful fake in the browser; the clock is fixed to Tue 2026-12-22 10:00, so the
 * visible week is Sun 20 – Sat 26 and "past" means before that moment.
 */

const NOW = new Date(2026, 11, 22, 10, 0)
const PATIENTS = [
  { id: 'p1', fullName: 'Ahmad Saleh', fileNumber: 'F-0001', phone: null },
  { id: 'p2', fullName: 'Maya Nassar', fileNumber: 'F-0002', phone: null },
]
const DOCTORS = [
  { id: 'd1', name: 'Dr. Rami' },
  { id: 'd2', name: 'Dr. Lina' },
]

function seedAppointment(overrides: Partial<Appointment>): Appointment {
  const patient = PATIENTS.find((p) => p.id === (overrides.patientId ?? 'p1'))!
  const doctor = DOCTORS.find((d) => d.id === (overrides.doctorId ?? 'd1'))!
  return {
    id: 'a1',
    date: '2026-12-23',
    startTime: '09:00',
    endTime: '10:00',
    status: 'PENDING',
    notes: null,
    patientId: patient.id,
    doctorId: doctor.id,
    patient: { id: patient.id, fullName: patient.fullName, fileNumber: patient.fileNumber },
    doctor,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...overrides,
  }
}

type FakeApi = {
  rows: Map<string, Appointment>
  patches: Array<{ id: string; body: Record<string, unknown> }>
  /** `newPatient` payloads sent with creates. */
  newPatients: Array<Record<string, unknown>>
  /** Hold every mutation until `release()` (to look at the optimistic state). */
  hold: () => void
  release: () => void
  /** Answer the next mutation with a 500. */
  failNext: () => void
}

async function mockAppointmentsApi(
  page: Page,
  initial: Appointment[],
  /** Doctors whose appointments can't be moved to a time that hasn't started (like the API). */
  inactiveDoctors: string[] = [],
): Promise<FakeApi> {
  const rows = new Map(initial.map((a) => [a.id, a]))
  const patches: FakeApi['patches'] = []
  const newPatients: FakeApi['newPatients'] = []
  let gate: Promise<void> | null = null
  let open: () => void = () => {}
  let fail = false
  let seq = 0

  const waitGate = async () => {
    if (gate) await gate
  }
  const takeFail = () => {
    const f = fail
    fail = false
    return f
  }

  await page.route('**/api/v1/appointments/lookups/patients*', (route) =>
    route.fulfill({ json: { data: PATIENTS } }),
  )
  await page.route('**/api/v1/appointments/lookups/doctors', (route) =>
    route.fulfill({ json: { data: DOCTORS } }),
  )
  await page.route(/\/api\/v1\/appointments(\/[^/?]+)?(\?.*)?$/, async (route: Route) => {
    const req = route.request()
    const url = new URL(req.url())
    const id = url.pathname.split('/appointments/')[1]

    if (req.method() === 'GET') {
      const from = url.searchParams.get('from') ?? ''
      const to = url.searchParams.get('to') ?? ''
      const data = [...rows.values()].filter((a) => a.date >= from && a.date < to)
      return route.fulfill({ json: { data } })
    }

    await waitGate()
    if (takeFail()) {
      return route.fulfill({
        status: 500,
        json: { code: 'INTERNAL_ERROR', message: 'Server error' },
      })
    }

    if (req.method() === 'POST') {
      const body = req.postDataJSON() as Appointment & {
        newPatient?: { fullName: string; fileNumber: string }
      }
      newPatients.push(...(body.newPatient ? [body.newPatient] : []))
      const slot = { date: body.date, startTime: body.startTime, endTime: body.endTime }
      const status = resolveStatus({
        slot,
        previous: null,
        requested: body.status,
        slotChanged: true,
        now: NOW,
      })!
      const { newPatient, ...rest } = body
      const row = seedAppointment({ ...rest, id: `srv-${++seq}`, status })
      if (newPatient) {
        row.patientId = `p-new-${seq}`
        row.patient = {
          id: row.patientId,
          fullName: newPatient.fullName,
          fileNumber: newPatient.fileNumber,
        }
      }
      rows.set(row.id, row)
      return route.fulfill({ status: 201, json: row })
    }

    const current = id ? rows.get(id) : undefined
    if (!current) return route.fulfill({ status: 404, json: { code: 'APPOINTMENT_NOT_FOUND' } })

    if (req.method() === 'PATCH') {
      const body = req.postDataJSON() as Partial<Appointment> & { status?: AppointmentStatus }
      patches.push({ id: current.id, body })
      const slot = {
        date: body.date ?? current.date,
        startTime: body.startTime ?? current.startTime,
        endTime: body.endTime ?? current.endTime,
      }
      const slotChanged =
        slot.date !== current.date ||
        slot.startTime !== current.startTime ||
        slot.endTime !== current.endTime
      const doctorId = body.doctorId ?? current.doctorId
      const hasStarted = new Date(`${slot.date}T${slot.startTime}`) <= NOW
      if (inactiveDoctors.includes(doctorId) && slotChanged && !hasStarted) {
        return route.fulfill({
          status: 400,
          json: {
            code: 'VALIDATION_ERROR',
            message: 'This doctor is inactive: their appointments cannot be moved to a later time',
            details: { field: 'doctorId' },
          },
        })
      }
      const status = resolveStatus({
        slot,
        previous: current.status,
        requested: body.status,
        slotChanged,
        now: NOW,
      })!
      const row = { ...current, ...body, ...slot, status }
      rows.set(row.id, row)
      return route.fulfill({ json: row })
    }

    rows.delete(current.id)
    return route.fulfill({ status: 204, body: '' })
  })

  return {
    rows,
    patches,
    newPatients,
    hold: () => {
      gate = new Promise<void>((resolve) => (open = resolve))
    },
    release: () => {
      gate = null
      open()
    },
    failNext: () => {
      fail = true
    },
  }
}

async function openCalendar(page: Page) {
  await page.clock.setFixedTime(NOW)
  await page.goto('/clinic/appointments')
  await expect(page.getByText('December 2026')).toBeVisible()
}

/** Calendar event block by its title text. */
const eventBlock = (page: Page, title: string) =>
  page.getByTestId('appointments-calendar').getByText(title, { exact: false }).first()

/** The clickable / draggable event element (v7 renders events as `div[role=button]`). */
const eventButton = (page: Page, title: string) =>
  page.getByTestId('appointments-calendar').getByRole('button').filter({ hasText: title }).first()

async function centerOf(locator: Locator) {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
}

/** Horizontal distance between two day columns, from their weekday headers. */
async function dayOffset(page: Page, fromDay: string, toDay: string) {
  const header = page.getByTestId('appointments-calendar')
  const a = await centerOf(header.getByText(fromDay, { exact: true }))
  const b = await centerOf(header.getByText(toDay, { exact: true }))
  return b.x - a.x
}

/** Pixels per hour on the time axis. */
async function hourHeight(page: Page) {
  // The axis covers the whole day, and the calendar may render a second copy of a label off
  // screen: the 10am that counts is the first one below 9am.
  const cal = page.getByTestId('appointments-calendar')
  const nine = await centerOf(cal.getByText('9am', { exact: true }).first())
  const tens = await Promise.all(
    (await cal.getByText('10am', { exact: true }).all()).map((label) => centerOf(label)),
  )
  const ten = tens.filter((t) => t.y > nine.y).sort((a, b) => a.y - b.y)[0]!
  return ten.y - nine.y
}

async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 8 })
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 })
  await page.mouse.up()
}

async function statusInDialog(page: Page, title: string) {
  await eventBlock(page, title).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Edit appointment' })).toBeVisible()
  const value = await dialog.locator('#appointment-status').innerText()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  return value.trim()
}

test.describe('appointments: calendar CRUD with optimistic updates', () => {
  test('shows the week with appointments, filling the page, with + in the toolbar', async ({
    page,
  }) => {
    await mockAppointmentsApi(page, [
      seedAppointment({ id: 'a1' }),
      seedAppointment({
        id: 'a2',
        patientId: 'p2',
        doctorId: 'd2',
        date: '2026-12-21',
        startTime: '13:00',
        endTime: '13:30',
        status: 'MISSED',
      }),
    ])
    await openCalendar(page)

    await expect(eventBlock(page, 'Ahmad Saleh · Dr. Rami')).toBeVisible()
    await expect(eventBlock(page, 'Maya Nassar · Dr. Lina')).toBeVisible()
    // No page title / legend above the calendar; the add button lives in its toolbar.
    await expect(page.getByRole('list', { name: 'Status colors' })).toHaveCount(0)
    const cal = page.getByTestId('appointments-calendar')
    await expect(cal.getByRole('button', { name: 'New appointment' })).toBeVisible()
    // The calendar reaches down to the bottom bar.
    const calBox = (await cal.boundingBox())!
    const navBox = (await page.getByRole('navigation', { name: 'Clinic' }).boundingBox())!
    expect(navBox.y - (calBox.y + calBox.height)).toBeLessThan(24)
    expect(calBox.y).toBeLessThan(24)
  })

  test('creating shows the appointment before the server answers', async ({ page }) => {
    const api = await mockAppointmentsApi(page, [])
    await openCalendar(page)
    api.hold()

    await page.getByRole('button', { name: 'New appointment' }).click()
    const dialog = page.getByRole('dialog')
    // The patient list is a filter: nothing is listed until something is typed.
    await expect(dialog.getByRole('list', { name: 'Patients' })).toHaveCount(0)
    await dialog.getByPlaceholder('Search name, file no. or phone').fill('maya')
    await dialog.getByRole('button', { name: /Maya Nassar/ }).click()
    await dialog.locator('#appointment-doctor').click()
    await page.getByRole('option', { name: 'Dr. Lina' }).click()
    await dialog.getByLabel('Date', { exact: true }).fill('2026-12-24')
    await dialog.getByLabel('Start').fill('11:00')
    await dialog.getByLabel('End').fill('11:45')
    await dialog.getByLabel('Notes').fill('First visit')
    await dialog.getByRole('button', { name: 'Create' }).click()

    await expect(dialog).toBeHidden()
    await expect(eventBlock(page, 'Maya Nassar · Dr. Lina')).toBeVisible()
    expect(api.rows.size).toBe(0) // the server hasn't answered yet

    api.release()
    await expect.poll(() => api.rows.size).toBe(1)
    const saved = [...api.rows.values()][0]
    expect(saved).toMatchObject({
      date: '2026-12-24',
      startTime: '11:00',
      endTime: '11:45',
      status: 'PENDING',
      notes: 'First visit',
    })
    await expect(eventBlock(page, 'Maya Nassar · Dr. Lina')).toBeVisible()
  })

  test('creating with a new patient sends the patient details', async ({ page }) => {
    const api = await mockAppointmentsApi(page, [])
    await openCalendar(page)

    await page.getByRole('button', { name: 'New appointment' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Add a new patient' }).click()
    await dialog.getByLabel('Full name').fill('Karim Fares')
    await dialog.getByLabel('File no.').fill('F-0042')
    await dialog.getByLabel('Phone').fill('+961 71 000 000')
    await dialog.getByLabel("Mother's name").fill('Hala')
    // The birth-date picker starts on the years most patients are born in.
    await dialog.getByLabel('Date of birth').click()
    const years = birthDatePicker(page).getByRole('group', { name: 'Year' }).getByRole('button')
    await expect(years.first()).toHaveText('1991')
    await expect(years.last()).toHaveText('2010')
    await page.keyboard.press('Escape')
    await expect(birthDatePicker(page)).toBeHidden()
    await expect(dialog).toBeVisible()
    await pickBirthDate(page, dialog.getByLabel('Date of birth'), '1990-05-17')
    await expect(dialog.getByLabel('Date of birth')).toContainText('May 17th, 1990')
    await dialog.locator('#new-patient-blood').click()
    await page.getByRole('option', { name: 'O+' }).click()
    await dialog.locator('#appointment-doctor').click()
    await page.getByRole('option', { name: 'Dr. Rami' }).click()
    await dialog.getByLabel('Date', { exact: true }).fill('2026-12-24')
    await dialog.getByLabel('Start').fill('10:00')
    await dialog.getByLabel('End').fill('10:30')
    await dialog.getByRole('button', { name: 'Create' }).click()

    await expect(dialog).toBeHidden()
    await expect(eventBlock(page, 'Karim Fares · Dr. Rami')).toBeVisible()
    await expect.poll(() => api.newPatients.length).toBe(1)
    expect(api.newPatients[0]).toEqual({
      fullName: 'Karim Fares',
      fileNumber: 'F-0042',
      phone: '+961 71 000 000',
      motherName: 'Hala',
      dateOfBirth: '1990-05-17',
      bloodType: 'O_POSITIVE',
    })
  })

  test('the new-patient form requires a name; the file number is optional', async ({ page }) => {
    const api = await mockAppointmentsApi(page, [])
    await openCalendar(page)

    await page.getByRole('button', { name: 'New appointment' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Add a new patient' }).click()
    await dialog.getByRole('button', { name: 'Create' }).click()

    await expect(dialog.getByText('Full name is required')).toBeVisible()
    await expect(dialog.getByText('File number is required')).toHaveCount(0)
    expect(api.rows.size).toBe(0)

    // Switching back shows the patient search again; its list opens while typing.
    await dialog.getByRole('button', { name: 'Pick an existing patient' }).click()
    const search = dialog.getByPlaceholder('Search name, file no. or phone')
    await expect(search).toBeVisible()
    await expect(dialog.getByRole('list', { name: 'Patients' })).toHaveCount(0)
    await search.fill('maya')
    await expect(dialog.getByRole('list', { name: 'Patients' })).toBeVisible()
  })

  test('dragging into the past completes it at once; a missed one stays missed', async ({
    page,
  }) => {
    const api = await mockAppointmentsApi(page, [
      seedAppointment({ id: 'a1' }),
      seedAppointment({
        id: 'a2',
        patientId: 'p2',
        doctorId: 'd2',
        date: '2026-12-21',
        startTime: '13:00',
        endTime: '14:00',
        status: 'MISSED',
      }),
    ])
    await openCalendar(page)
    api.hold()

    // Wed 23 (future, pending) → Mon 21 (past).
    const pending = await centerOf(eventBlock(page, 'Ahmad Saleh · Dr. Rami'))
    await drag(page, pending, await dayOffset(page, 'Wed', 'Mon'), 0)
    await expect.poll(() => api.patches.length).toBe(0) // held
    expect(await statusInDialog(page, 'Ahmad Saleh · Dr. Rami')).toBe('Completed')

    api.release()
    await expect.poll(() => api.patches.length).toBe(1)
    expect(api.patches[0]).toEqual({
      id: 'a1',
      body: { date: '2026-12-21', startTime: '09:00', endTime: '10:00' },
    })
    await expect.poll(() => api.rows.get('a1')?.status).toBe('COMPLETED')

    // A missed visit moved within the past keeps its status.
    const missed = await centerOf(eventBlock(page, 'Maya Nassar · Dr. Lina'))
    await drag(page, missed, await dayOffset(page, 'Mon', 'Sun'), 0)
    await expect.poll(() => api.rows.get('a2')?.date).toBe('2026-12-20')
    expect(api.rows.get('a2')?.status).toBe('MISSED')
  })

  test('a cancelled appointment dragged into the future becomes pending', async ({ page }) => {
    const api = await mockAppointmentsApi(page, [
      seedAppointment({ id: 'a1', date: '2026-12-21', status: 'CANCELLED' }),
    ])
    await openCalendar(page)

    const block = await centerOf(eventBlock(page, 'Ahmad Saleh · Dr. Rami'))
    await drag(page, block, await dayOffset(page, 'Mon', 'Fri'), 0)

    await expect.poll(() => api.rows.get('a1')?.date).toBe('2026-12-25')
    expect(api.rows.get('a1')?.status).toBe('PENDING')
    expect(await statusInDialog(page, 'Ahmad Saleh · Dr. Rami')).toBe('Pending')
  })

  test('resizing changes the end time', async ({ page }) => {
    const api = await mockAppointmentsApi(page, [seedAppointment({ id: 'a1' })])
    await openCalendar(page)

    // The resize handle is a bar straddling the event's bottom edge, shown on hover.
    const box = (await eventButton(page, 'Ahmad Saleh').boundingBox())!
    const edge = { x: box.x + box.width / 2, y: box.y + box.height }
    await page.mouse.move(edge.x, edge.y - 10)
    await drag(page, edge, 0, await hourHeight(page)) // +1 hour

    await expect.poll(() => api.rows.get('a1')?.endTime).toBe('11:00')
    expect(api.patches[0]?.body).toMatchObject({ startTime: '09:00', endTime: '11:00' })
  })

  test('each status has its own color on the calendar', async ({ page }) => {
    await mockAppointmentsApi(page, [
      seedAppointment({ id: 'a1', status: 'PENDING' }),
      seedAppointment({ id: 'a2', patientId: 'p2', date: '2026-12-21', status: 'COMPLETED' }),
      seedAppointment({
        id: 'a3',
        doctorId: 'd2',
        date: '2026-12-21',
        startTime: '13:00',
        endTime: '13:30',
        status: 'MISSED',
      }),
      seedAppointment({
        id: 'a4',
        patientId: 'p2',
        doctorId: 'd2',
        date: '2026-12-24',
        status: 'CANCELLED',
      }),
    ])
    await openCalendar(page)

    const color = (title: string) =>
      eventButton(page, title).evaluate((el) =>
        (el as HTMLElement).style.getPropertyValue('--fc-event-color'),
      )
    expect(await color('Ahmad Saleh · Dr. Rami')).toBe('#2563eb')
    expect(await color('Maya Nassar · Dr. Rami')).toBe('#16a34a')
    expect(await color('Ahmad Saleh · Dr. Lina')).toBe('#dc2626')
    expect(await color('Maya Nassar · Dr. Lina')).toBe('#6b7280')
  })

  test('a failed move rolls back and says so', async ({ page }) => {
    const api = await mockAppointmentsApi(page, [seedAppointment({ id: 'a1' })])
    await openCalendar(page)
    const before = await centerOf(eventBlock(page, 'Ahmad Saleh · Dr. Rami'))
    api.failNext()

    await drag(page, before, await dayOffset(page, 'Wed', 'Fri'), 0)

    await expect(page.getByText('Server error')).toBeVisible()
    await expect
      .poll(async () => Math.round((await centerOf(eventBlock(page, 'Ahmad Saleh · Dr. Rami'))).x))
      .toBe(Math.round(before.x))
    expect(api.rows.get('a1')?.date).toBe('2026-12-23')
  })

  test("an inactive doctor's appointment moves within the past, never to a later time", async ({
    page,
  }) => {
    const api = await mockAppointmentsApi(
      page,
      [seedAppointment({ id: 'a1', doctorId: 'd2', date: '2026-12-21', status: 'COMPLETED' })],
      ['d2'],
    )
    await openCalendar(page)

    // Mon 21 → Fri 25 (not started yet): refused, and the block goes back.
    const before = await centerOf(eventBlock(page, 'Ahmad Saleh · Dr. Lina'))
    await drag(page, before, await dayOffset(page, 'Mon', 'Fri'), 0)
    await expect(page.getByText('their appointments cannot be moved to a later time')).toBeVisible()
    await expect
      .poll(async () => Math.round((await centerOf(eventBlock(page, 'Ahmad Saleh · Dr. Lina'))).x))
      .toBe(Math.round(before.x))
    expect(api.rows.get('a1')?.date).toBe('2026-12-21')

    // Mon 21 → Sun 20 (still in the past): allowed, to record what was done.
    await drag(page, before, await dayOffset(page, 'Mon', 'Sun'), 0)
    await expect.poll(() => api.rows.get('a1')?.date).toBe('2026-12-20')
    expect(api.rows.get('a1')?.status).toBe('COMPLETED')
  })

  test('editing and deleting from the dialog', async ({ page }) => {
    const api = await mockAppointmentsApi(page, [seedAppointment({ id: 'a1' })])
    await openCalendar(page)

    await eventBlock(page, 'Ahmad Saleh · Dr. Rami').click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('#appointment-status').click()
    await page.getByRole('option', { name: 'Cancelled' }).click()
    await dialog.getByLabel('Notes').fill('Patient called')
    await dialog.getByRole('button', { name: 'Save' }).click()

    await expect.poll(() => api.rows.get('a1')?.status).toBe('CANCELLED')
    expect(api.rows.get('a1')?.notes).toBe('Patient called')

    await eventBlock(page, 'Ahmad Saleh · Dr. Rami').click()
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await dialog.getByRole('button', { name: 'Confirm delete' }).click()

    await expect(eventBlock(page, 'Ahmad Saleh · Dr. Rami')).toBeHidden()
    await expect.poll(() => api.rows.size).toBe(0)
  })
})
