import { expect, type Locator, type Page, type Route, test } from '@playwright/test'

import { resolveStatus } from '../../src/features/clinic/appointments/status'
import type { Appointment, AppointmentStatus } from '../../src/services/appointments'
import { birthDatePicker, pickBirthDate } from './helpers/birthDate'
import { emptySidePanel, openSection, sidePanel } from './helpers/sidePanel'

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
      // Like the API: a doctor's calendar asks for their appointments only.
      const doctorId = url.searchParams.get('doctorId')
      const data = [...rows.values()].filter(
        (a) => a.date >= from && a.date < to && (!doctorId || a.doctorId === doctorId),
      )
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

/** Opens one doctor's calendar (the appointments page lists the doctors first). */
async function openCalendar(page: Page, doctorId = 'd1') {
  await page.clock.setFixedTime(NOW)
  await page.goto(`/clinic/appointments/${doctorId}`)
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

async function statusInPanel(page: Page, title: string) {
  await eventBlock(page, title).click()
  const panel = sidePanel(page)
  await expect(panel.getByRole('heading', { name: title.split(' · ')[0] })).toBeVisible()
  await openSection(panel, 'Time and doctor')
  // The status is the checked card of the status group.
  const value = await panel
    .getByRole('radiogroup', { name: 'Status' })
    .getByRole('radio', { checked: true })
    .innerText()
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(panel).toBeHidden()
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
    // Only this doctor's calendar.
    await expect(eventBlock(page, 'Maya Nassar · Dr. Lina')).toBeHidden()
    // No page title / legend above the calendar; the add button lives in its toolbar.
    await expect(page.getByRole('list', { name: 'Status colors' })).toHaveCount(0)
    const cal = page.getByTestId('appointments-calendar')
    await expect(cal.getByRole('button', { name: 'New appointment' })).toBeVisible()
    await expect(cal.getByRole('button', { name: 'Back to doctors' })).toBeVisible()
    // The calendar reaches down to the bottom bar.
    const calBox = (await cal.boundingBox())!
    const navBox = (await page.getByRole('navigation', { name: 'Clinic' }).boundingBox())!
    expect(navBox.y - (calBox.y + calBox.height)).toBeLessThan(24)
    expect(calBox.y).toBeLessThan(24)
  })

  test('creating shows the appointment before the server answers', async ({ page }) => {
    const api = await mockAppointmentsApi(page, [])
    await openCalendar(page, 'd2')
    api.hold()

    await page.getByRole('button', { name: 'New appointment' }).click()
    const dialog = sidePanel(page)
    // The patient list is a filter: nothing is listed until something is typed.
    await expect(dialog.getByRole('list', { name: 'Patients' })).toHaveCount(0)
    await dialog.getByPlaceholder('Search name, file no. or phone').fill('maya')
    await dialog.getByRole('button', { name: /Maya Nassar/ }).click()
    // The calendar's doctor is chosen already.
    // "Time and doctor" starts folded: the slot came from the calendar.
    await openSection(dialog, 'Time and doctor')
    await expect(dialog.locator('#appointment-doctor')).toContainText('Dr. Lina')
    await dialog.getByLabel('Date', { exact: true }).fill('2026-12-24')
    await dialog.getByLabel('Start').fill('11:00')
    await dialog.getByLabel('End').fill('11:45')
    await openSection(dialog, 'Time and doctor')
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
    const dialog = sidePanel(page)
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
    // The calendar's doctor, fixed: an appointment here is always theirs.
    await openSection(dialog, 'Time and doctor')
    await expect(dialog.locator('#appointment-doctor')).toContainText('Dr. Rami')
    await expect(dialog.locator('#appointment-doctor')).toBeDisabled()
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
    const dialog = sidePanel(page)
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
    expect(await statusInPanel(page, 'Ahmad Saleh · Dr. Rami')).toBe('Completed')

    api.release()
    await expect.poll(() => api.patches.length).toBe(1)
    expect(api.patches[0]).toEqual({
      id: 'a1',
      body: { date: '2026-12-21', startTime: '09:00', endTime: '10:00' },
    })
    await expect.poll(() => api.rows.get('a1')?.status).toBe('COMPLETED')

    // A missed visit moved within the past keeps its status.
    const missed = await centerOf(eventBlock(page, 'Maya Nassar · Dr. Rami'))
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
    expect(await statusInPanel(page, 'Ahmad Saleh · Dr. Rami')).toBe('Pending')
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
    await openCalendar(page, 'd2')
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
    await openCalendar(page, 'd2')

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

  test('editing in place and deleting from the side panel', async ({ page }) => {
    const api = await mockAppointmentsApi(page, [seedAppointment({ id: 'a1' })])
    await openCalendar(page)

    await eventBlock(page, 'Ahmad Saleh · Dr. Rami').click()
    const dialog = sidePanel(page)
    // Nothing to undo yet: Cancel waits for an edit.
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await openSection(dialog, 'Time and doctor')
    // Status is a row of coloured cards: one click picks it. Notes sit in the same section.
    const statuses = dialog.getByRole('radiogroup', { name: 'Status' })
    await statuses.getByRole('radio', { name: 'Cancelled' }).click()
    await expect(statuses.getByRole('radio', { name: 'Cancelled' })).toBeChecked()
    await dialog.getByLabel('Notes').fill('Patient called')
    await dialog.getByRole('button', { name: 'Save' }).click()

    await expect.poll(() => api.rows.get('a1')?.status).toBe('CANCELLED')
    expect(api.rows.get('a1')?.notes).toBe('Patient called')
    // Saving keeps the panel on the appointment, showing what was saved.
    await expect(dialog.getByTestId('appointment-status-badge')).toHaveText('Cancelled')
    await expect(dialog.getByLabel('Notes')).toHaveValue('Patient called')
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled()

    // Cancel puts an unsaved edit back.
    await dialog.getByLabel('Notes').fill('Typo')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog.getByLabel('Notes')).toHaveValue('Patient called')

    await dialog.getByRole('button', { name: 'Delete' }).click()
    await dialog.getByRole('button', { name: 'Confirm delete' }).click()

    await expect(eventBlock(page, 'Ahmad Saleh · Dr. Rami')).toBeHidden()
    await expect(dialog).toBeHidden()
    await expect.poll(() => api.rows.size).toBe(0)
  })

  test('the side panel sits beside the calendar; switching asks before dropping edits', async ({
    page,
  }) => {
    await mockAppointmentsApi(page, [
      seedAppointment({ id: 'a1' }),
      seedAppointment({
        id: 'a2',
        patientId: 'p2',
        date: '2026-12-21',
        startTime: '13:00',
        endTime: '13:30',
      }),
    ])
    await openCalendar(page)
    const cal = page.getByTestId('appointments-calendar')

    // Nothing chosen yet: the panel is already there, listing the doctor's appointments.
    const empty = emptySidePanel(page)
    await expect(empty.getByRole('heading', { name: 'Dr. Rami' })).toBeVisible()
    await expect(
      empty.getByRole('list', { name: 'Appointments in view' }).getByRole('button'),
    ).toHaveCount(2)
    await expect(empty.getByRole('button', { name: 'Close' })).toHaveCount(0)
    const calWidth = (await cal.boundingBox())!.width

    await eventBlock(page, 'Ahmad Saleh · Dr. Rami').click()
    const panel = sidePanel(page)
    await expect(panel.getByRole('heading', { name: 'Ahmad Saleh' })).toBeVisible()
    // One section at a time, picked in the panel's icon bar: the patient first.
    await expect(panel.getByRole('tab', { name: 'Time and doctor' })).toBeVisible()
    await expect(panel.getByRole('tab', { name: 'Patient' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(panel.getByLabel('Notes')).toBeHidden()
    await expect(empty).toHaveCount(0)
    // No dialog or backdrop; the panel fills the same column, right of the calendar.
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const calBox = (await cal.boundingBox())!
    const panelBox = (await panel.boundingBox())!
    expect(Math.abs(calBox.width - calWidth)).toBeLessThan(2)
    expect(panelBox.x).toBeGreaterThanOrEqual(calBox.x + calBox.width - 1)
    expect(Math.abs(panelBox.height - calBox.height)).toBeLessThan(2)
    expect(panelBox.width).toBeLessThanOrEqual(36 * 16)

    // Another appointment swaps the content; the panel stays open.
    await eventBlock(page, 'Maya Nassar · Dr. Rami').click()
    await expect(panel.getByRole('heading', { name: 'Maya Nassar' })).toBeVisible()

    // The icon bar shows one section and hides the others; notes live with the time and doctor.
    await expect(panel.getByRole('tab', { name: 'Notes' })).toHaveCount(0)
    await panel.getByRole('tab', { name: 'Time and doctor' }).click()
    await expect(panel.getByLabel('Notes')).toBeVisible()
    await expect(panel.getByRole('heading', { name: 'Patient', exact: true })).toBeHidden()

    // Unsaved edits: asked before switching; Cancel keeps them.
    await panel.getByLabel('Notes').fill('Call back')
    await eventBlock(page, 'Ahmad Saleh · Dr. Rami').click()
    const confirm = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' })
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(panel.getByRole('heading', { name: 'Maya Nassar' })).toBeVisible()
    await expect(panel.getByLabel('Notes')).toHaveValue('Call back')

    // Closing asks too; discarding shows the doctor's appointments again.
    await panel.getByRole('button', { name: 'Close' }).click()
    await confirm.getByRole('button', { name: 'Discard changes' }).click()
    await expect(panel).toBeHidden()
    await expect(empty.getByRole('heading', { name: 'Dr. Rami' })).toBeVisible()
  })

  test("the doctors page opens a doctor's calendar; its back button returns", async ({ page }) => {
    const api = await mockAppointmentsApi(page, [
      seedAppointment({ id: 'a1' }),
      seedAppointment({
        id: 'a2',
        patientId: 'p2',
        doctorId: 'd2',
        date: '2026-12-21',
        startTime: '13:00',
        endTime: '13:30',
      }),
    ])
    await page.clock.setFixedTime(NOW)
    await page.goto('/clinic/appointments')
    // A card per doctor, with this week's appointment count; no calendar yet.
    await expect(page.getByRole('heading', { level: 1, name: 'Doctors' })).toBeVisible()
    const doctors = page.getByRole('list', { name: 'Doctors' })
    const lina = doctors.getByRole('button', { name: /Dr\. Lina/ })
    await expect(lina).toContainText('Appointments this week: 1')
    await expect(page.getByTestId('appointments-calendar')).toHaveCount(0)

    await lina.click()
    await expect(page).toHaveURL(/\/clinic\/appointments\/d2$/)
    await expect(eventBlock(page, 'Maya Nassar · Dr. Lina')).toBeVisible()
    await expect(eventBlock(page, 'Ahmad Saleh · Dr. Rami')).toBeHidden()
    // The panel shows the doctor's appointments on screen (no doctor switch), each opening it.
    const empty = emptySidePanel(page)
    await expect(empty.getByRole('heading', { name: 'Dr. Lina' })).toBeVisible()
    await expect(empty.getByRole('combobox')).toHaveCount(0)
    const list = empty.getByRole('list', { name: 'Appointments in view' })
    await expect(list.getByRole('button')).toHaveCount(1)

    // A reload keeps the doctor; a new appointment starts with them.
    await page.reload()
    await expect(eventBlock(page, 'Maya Nassar · Dr. Lina')).toBeVisible()
    await page.getByRole('button', { name: 'New appointment' }).click()
    await expect(sidePanel(page).locator('#appointment-doctor')).toContainText('Dr. Lina')
    await sidePanel(page).getByRole('button', { name: 'Close' }).click()

    await list.getByRole('button').click()
    await expect(sidePanel(page).getByRole('heading', { name: 'Maya Nassar' })).toBeVisible()
    await sidePanel(page).getByRole('button', { name: 'Close' }).click()

    // The back button in the calendar's header returns to the doctors.
    await page.getByRole('button', { name: 'Back to doctors' }).click()
    await expect(page).toHaveURL(/\/clinic\/appointments$/)
    await expect(doctors.getByRole('button', { name: /Dr\. Rami/ })).toBeVisible()
    expect(api.rows.size).toBe(2)
  })

  test('the slot being created shows as a pastel draft that follows the typed times', async ({
    page,
  }) => {
    await mockAppointmentsApi(page, [])
    await openCalendar(page)
    const draft = page.getByTestId('appointments-calendar').locator('.calendar-draft')
    await expect(draft).toHaveCount(0)

    await page.getByRole('button', { name: 'New appointment' }).click()
    const panel = sidePanel(page)
    await expect(draft).toHaveCount(1)
    await expect(draft).toContainText('New appointment')

    // It moves with the times typed in the panel; half-typed times draw nothing meanwhile.
    await openSection(panel, 'Time and doctor')
    await panel.getByLabel('Start').fill('14:00')
    await panel.getByLabel('End').fill('15:30')
    await expect(draft).toContainText('2:00')
    await expect(draft).toContainText('3:30')

    // Switching to free time keeps it, under that name.
    await panel.getByRole('tab', { name: 'Free time' }).click()
    await expect(draft).toContainText('New free time')
    await expect(draft).toContainText('3:30')

    // Closing the panel drops it.
    await panel.getByRole('button', { name: 'Close' }).click()
    await expect(panel).toBeHidden()
    await expect(draft).toHaveCount(0)
  })

  test('Escape from anywhere lets go of the selection, asking first about unsaved edits', async ({
    page,
  }) => {
    await mockAppointmentsApi(page, [seedAppointment({ id: 'a1' })])
    await openCalendar(page)
    const panel = sidePanel(page)

    // A new slot, with focus still on the calendar's + button: Escape drops it.
    await page.getByRole('button', { name: 'New appointment' }).click()
    await expect(panel).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await expect(page.getByTestId('appointments-calendar').locator('.calendar-draft')).toHaveCount(
      0,
    )

    // A selected appointment with unsaved notes: Escape asks; Cancel keeps it, Discard lets go.
    await eventBlock(page, 'Ahmad Saleh · Dr. Rami').click()
    await openSection(panel, 'Time and doctor')
    await panel.getByLabel('Notes').fill('Call back')
    await page.getByTestId('appointments-calendar').getByText('December 2026').click()
    await page.keyboard.press('Escape')
    const confirm = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' })
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(panel.getByLabel('Notes')).toHaveValue('Call back')
    await page.getByTestId('appointments-calendar').getByText('December 2026').click()
    await page.keyboard.press('Escape')
    await confirm.getByRole('button', { name: 'Discard changes' }).click()
    await expect(panel).toBeHidden()
  })

  test("the chosen patient's details are edited in place and saved to the patient", async ({
    page,
  }) => {
    const api = await mockAppointmentsApi(page, [seedAppointment({ id: 'a1' })])
    let record = {
      ...PATIENTS[0]!,
      motherName: null,
      dateOfBirth: null,
      bloodType: null,
      isActive: true,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      visits: { count: 1, last: null },
      balance: { due: 0, refund: 0 },
    }
    const patches: unknown[] = []
    await page.route('**/api/v1/patients/p1', async (route) => {
      if (route.request().method() === 'PATCH') {
        const body = route.request().postDataJSON() as Partial<typeof record>
        patches.push(body)
        record = { ...record, ...body }
      }
      return route.fulfill({ json: record })
    })
    await openCalendar(page)

    await eventBlock(page, 'Ahmad Saleh · Dr. Rami').click()
    const panel = sidePanel(page)
    const details = panel.getByRole('region', { name: "Patient's details" })
    await expect(details.getByLabel('Full name')).toHaveValue('Ahmad Saleh')
    await expect(details.getByRole('button', { name: 'Save patient' })).toHaveCount(0)

    // A correction shows its own Save; Enter saves the patient, not the appointment.
    await details.getByLabel('Phone').fill('0599 000 111')
    await expect(details.getByRole('button', { name: 'Save patient' })).toBeVisible()
    await details.getByLabel('Phone').press('Enter')
    await expect.poll(() => patches.length).toBe(1)
    expect(patches[0]).toMatchObject({ fullName: 'Ahmad Saleh', phone: '0599 000 111' })
    await expect(page.getByText('Patient details saved')).toBeVisible()
    await expect(details.getByRole('button', { name: 'Save patient' })).toHaveCount(0)
    await expect(details.getByLabel('Phone')).toHaveValue('0599 000 111')
    // The appointment itself was not saved.
    expect(api.patches).toHaveLength(0)

    // Unsaved patient edits count for the panel: closing asks first.
    await details.getByLabel('Phone').fill('0599 999 999')
    await panel.getByRole('button', { name: 'Close' }).click()
    await expect(page.getByRole('alertdialog', { name: 'Discard unsaved changes?' })).toBeVisible()
  })

  test('on a phone the side panel is a full-width sheet', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await mockAppointmentsApi(page, [])
    await openCalendar(page)
    // No empty panel on a phone: the calendar has the whole width until something is chosen.
    await expect(emptySidePanel(page)).toBeHidden()

    await page.getByRole('button', { name: 'New appointment' }).click()
    const panel = sidePanel(page)
    await expect(panel.getByRole('heading', { name: 'New appointment' })).toBeVisible()
    const box = (await panel.boundingBox())!
    expect(box.x).toBeLessThan(1)
    expect(box.width).toBeGreaterThan(389)
    await panel.getByRole('button', { name: 'Close' }).click()
    await expect(panel).toBeHidden()
  })

  test('Appointments reopens where it was left: the last calendar, or the doctors list', async ({
    page,
  }) => {
    await mockAppointmentsApi(page, [])
    await openCalendar(page, 'd2')
    await expect(emptySidePanel(page).getByRole('heading', { name: 'Dr. Lina' })).toBeVisible()
    const nav = page.getByRole('navigation', { name: 'Clinic' })
    const goBackViaNav = async () => {
      await nav.getByRole('link', { name: 'Settings' }).click()
      await expect(page).toHaveURL(/\/clinic\/settings/)
      await nav.getByRole('link', { name: 'Appointments' }).click()
    }

    // Another page and back: the same doctor's calendar, no stop on the doctors list.
    await goBackViaNav()
    await expect(page).toHaveURL(/\/clinic\/appointments\/d2$/)
    await expect(page.getByText('December 2026')).toBeVisible()
    // Also after a reload of the clinic home (kept for the tab).
    await page.goto('/clinic')
    await expect(page).toHaveURL(/\/clinic\/appointments\/d2$/)

    // Back on the doctors list: Appointments opens the list again.
    await page.getByRole('button', { name: 'Back to doctors' }).click()
    await expect(page).toHaveURL(/\/clinic\/appointments$/)
    await goBackViaNav()
    await expect(page).toHaveURL(/\/clinic\/appointments$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Doctors' })).toBeVisible()

    // A doctor the API doesn't list is never remembered.
    await page.goto('/clinic/appointments/unknown-doctor')
    await expect(page.getByText('December 2026')).toBeVisible()
    await goBackViaNav()
    await expect(page).toHaveURL(/\/clinic\/appointments$/)
  })
})
