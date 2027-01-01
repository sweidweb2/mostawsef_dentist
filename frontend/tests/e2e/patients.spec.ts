import { expect, type Page, type Route, test } from '@playwright/test'

import type { AppointmentStatus, BloodType } from '../../src/services/appointments'
import type {
  PatientDetails,
  PatientListItem,
  PatientsPage,
  PatientVisit,
  PatientVisitsPage,
} from '../../src/services/patients'
import type { Work } from '../../src/services/works'
import { birthDatePicker, pickBirthDate } from './helpers/birthDate'
import { confirmHoldToDelete } from './helpers/holdToDelete'
import { sidePanel } from './helpers/sidePanel'

/**
 * Clinic patients (public): paginated/filterable table → patient details with visits.
 * The API is a fake in the browser that filters and pages like the real one; clock fixed.
 */

const NOW = new Date(2026, 11, 22, 10, 0)
const BLOODS: BloodType[] = ['A_POSITIVE', 'O_NEGATIVE', 'B_POSITIVE']

/** Patients 1–3 share some lookup values, so each extra field narrows the result. */
const LOOKUP: Record<number, { phone: string; motherName: string; dateOfBirth: string }> = {
  1: { phone: '0991 234 567', motherName: 'Huda', dateOfBirth: '1990-04-02' },
  2: { phone: '0993 111 222', motherName: 'Huda', dateOfBirth: '1990-04-02' },
  3: { phone: '0944 234 000', motherName: 'Huda Saleh', dateOfBirth: '1985-07-15' },
}

/** 25 active patients, then patient 26 who is inactive (hidden from the list by default). */
const patients: PatientListItem[] = Array.from({ length: 26 }, (_, i) => {
  const n = i + 1
  return {
    id: `p${n}`,
    fullName: `Patient ${String(n).padStart(2, '0')}`,
    fileNumber: `F-${String(n).padStart(3, '0')}`,
    phone: LOOKUP[n]?.phone ?? null,
    motherName: LOOKUP[n]?.motherName ?? null,
    dateOfBirth: LOOKUP[n]?.dateOfBirth ?? null,
    bloodType: BLOODS[i % 3] ?? null,
    isActive: n !== 26,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    visitsCount: n === 1 ? 12 : 0,
    lastVisit: n === 1 ? '2026-12-10' : null,
    // Patient 01 still owes money, patient 02 is owed a refund, the rest are settled.
    balance: { due: n === 1 ? 40 : 0, refund: n === 2 ? 15 : 0 },
  }
})

/** Patient 01's works: one still to pay, one settled. */
const works: Work[] = [
  {
    id: 'w1',
    total: 100,
    paid: 60,
    remaining: 40,
    balance: 'due',
    paymentCount: 1,
    appointmentCount: 0,
    patientId: 'p1',
    doctorId: 'd1',
    patient: { id: 'p1', fullName: 'Patient 01', fileNumber: 'F-001' },
    doctor: { id: 'd1', name: 'Dr. Sami' },
    items: [
      {
        id: 'i-c1',
        workCategoryId: 'c1',
        workCategory: { id: 'c1', name: 'Filling' },
        chartType: null,
        teeth: [],
        addedOn: '2026-01-01',
        price: 100,
        quantity: 1,
        amount: 100,
      },
    ],
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  },
  {
    id: 'w2',
    total: 50,
    paid: 50,
    remaining: 0,
    balance: 'settled',
    paymentCount: 1,
    appointmentCount: 0,
    patientId: 'p1',
    doctorId: 'd1',
    patient: { id: 'p1', fullName: 'Patient 01', fileNumber: 'F-001' },
    doctor: { id: 'd1', name: 'Dr. Sami' },
    items: [
      {
        id: 'i-c2',
        workCategoryId: 'c2',
        workCategory: { id: 'c2', name: 'Cleaning' },
        chartType: null,
        teeth: [],
        addedOn: '2026-01-01',
        price: 50,
        quantity: 1,
        amount: 50,
      },
    ],
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  },
]

const STATUSES: AppointmentStatus[] = ['COMPLETED', 'COMPLETED', 'MISSED', 'CANCELLED']
const visits: PatientVisit[] = Array.from({ length: 12 }, (_, i) => ({
  id: `a${i + 1}`,
  date: `2026-${String(i + 1).padStart(2, '0')}-10`,
  startTime: '09:00',
  endTime: '09:30',
  status: i === 11 ? 'PENDING' : (STATUSES[i % 4] as AppointmentStatus),
  notes: i === 0 ? 'First check-up' : null,
  doctor: { id: 'd1', name: 'Dr. Sami' },
}))

function pageOf<T>(rows: T[], url: URL) {
  const page = Number(url.searchParams.get('page') ?? 1)
  const limit = Number(url.searchParams.get('limit') ?? 20)
  return {
    data: rows.slice((page - 1) * limit, page * limit),
    meta: { page, limit, total: rows.length },
  }
}

async function mockPatientsApi(page: Page) {
  const listQueries: URLSearchParams[] = []
  /** PATCH bodies, and the fields they changed per patient (the fixtures stay untouched). */
  const patches: Partial<PatientListItem>[] = []
  const edits = new Map<string, Partial<PatientListItem>>()
  const deleted = new Set<string>()

  await page.route(/\/api\/v1\/doctors(\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        data: [
          { id: 'd1', name: 'Dr. Sami', phone: null, isActive: true, createdAt: '', updatedAt: '' },
        ],
        meta: { page: 1, limit: 100, total: 1 },
      },
    }),
  )

  // The patient's tooth chart: nothing treated.
  await page.route(/\/api\/v1\/works\/teeth(\?.*)?$/, (route) => {
    const patientId = new URL(route.request().url()).searchParams.get('patientId')
    return route.fulfill({ json: { patientId, teeth: [] } })
  })
  await page.route(/\/api\/v1\/works(\?.*)?$/, (route) => {
    const url = new URL(route.request().url())
    const patientId = url.searchParams.get('patientId')
    return route.fulfill({
      json: pageOf(
        works.filter((w) => w.patientId === patientId),
        url,
      ),
    })
  })

  await page.route(/\/api\/v1\/patients(\/[^?]*)?(\?.*)?$/, async (route: Route) => {
    const url = new URL(route.request().url())
    const [, , , id, sub] = url.pathname.split('/').filter(Boolean)

    if (!id) {
      listQueries.push(url.searchParams)
      const param = (key: string) => url.searchParams.get(key)?.toLowerCase()
      // Same rules as the API: every given field must match; names word by word; active only
      // unless the status filter says otherwise.
      const words = (value: string | null, query: string | undefined) =>
        !query || query.split(/\s+/).every((w) => (value ?? '').toLowerCase().includes(w))
      const status = param('status') ?? 'active'
      const rows = patients
        .map((p) => ({ ...p, ...edits.get(p.id) }))
        .filter(
          (p) =>
            !deleted.has(p.id) &&
            (status === 'all' || p.isActive === (status === 'active')) &&
            words(p.fullName, param('fullName')) &&
            words(p.motherName, param('motherName')) &&
            (!param('phone') || (p.phone ?? '').includes(param('phone') ?? '')) &&
            (!param('dateOfBirth') || p.dateOfBirth === param('dateOfBirth')),
        )
      const body: PatientsPage = pageOf(rows, url)
      return route.fulfill({ json: body })
    }

    const stored = patients.find((p) => p.id === id)
    const found =
      stored && !deleted.has(stored.id) ? { ...stored, ...edits.get(stored.id) } : undefined
    if (!found) {
      return route.fulfill({
        status: 404,
        json: { code: 'PATIENT_NOT_FOUND', message: 'Patient not found' },
      })
    }

    if (route.request().method() === 'DELETE') {
      deleted.add(found.id)
      return route.fulfill({ status: 204 })
    }

    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON() as Partial<PatientListItem>
      patches.push(body)
      if (body.fileNumber?.toLowerCase() === 'f-002') {
        return route.fulfill({
          status: 409,
          json: {
            code: 'PATIENT_FILE_NUMBER_TAKEN',
            message: 'A patient with this file number already exists',
          },
        })
      }
      edits.set(found.id, { ...edits.get(found.id), ...body })
      return route.fulfill({ json: { ...found, ...body } })
    }

    if (sub === 'appointments') {
      const status = url.searchParams.get('status')
      const own = found.id === 'p1' ? visits : []
      const rows = own
        .filter((v) => !status || v.status === status)
        .sort((a, b) => b.date.localeCompare(a.date))
      const body: PatientVisitsPage = pageOf(rows, url)
      return route.fulfill({ json: body })
    }

    const body: PatientDetails = {
      id: found.id,
      fullName: found.fullName,
      fileNumber: found.fileNumber,
      phone: found.phone,
      motherName: found.motherName,
      dateOfBirth: found.dateOfBirth,
      bloodType: found.bloodType,
      isActive: found.isActive,
      createdAt: found.createdAt,
      updatedAt: found.updatedAt,
      visits: {
        total: found.id === 'p1' ? 12 : 0,
        byStatus:
          found.id === 'p1'
            ? { PENDING: 1, COMPLETED: 6, MISSED: 3, CANCELLED: 2 }
            : { PENDING: 0, COMPLETED: 0, MISSED: 0, CANCELLED: 0 },
        firstVisit: found.id === 'p1' ? '2026-01-10' : null,
        lastVisit: found.lastVisit,
        nextVisit: found.id === 'p1' ? '2026-12-10' : null,
      },
      balance: found.balance,
    }
    return route.fulfill({ json: body })
  })

  return { lastListQuery: () => listQueries.at(-1), patches, deleted }
}

const rows = (page: Page) => page.getByRole('table', { name: 'Patients' }).locator('tbody tr')

test.describe('clinic: patients', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(NOW)
  })

  test('opens from the bottom navbar and pages through the table', async ({ page }) => {
    await mockPatientsApi(page)
    await page.goto('/clinic/appointments')
    await page
      .getByRole('navigation', { name: 'Clinic' })
      .getByRole('link', { name: 'Patients' })
      .click()

    await expect(page).toHaveURL(/\/clinic\/patients$/)
    await expect(page.getByRole('heading', { name: 'Patients' })).toBeVisible()
    await expect(rows(page)).toHaveCount(20)
    await expect(rows(page).first()).toContainText('Patient 01')
    await expect(rows(page).first()).toContainText('F-001')
    await expect(page.getByText('Showing 1–20 of 25')).toBeVisible()

    await page.getByRole('button', { name: 'Page 2' }).click()
    await expect(page).toHaveURL(/page=2/)
    await expect(rows(page)).toHaveCount(5)
    await expect(page.getByRole('button', { name: 'Page 2' })).toHaveAttribute(
      'aria-current',
      'page',
    )

    await page.getByRole('combobox', { name: 'Rows per page' }).click()
    await page.getByRole('option', { name: '10', exact: true }).click()
    await expect(page).toHaveURL(/limit=10/)
    await expect(page).not.toHaveURL(/page=2/)
    await expect(rows(page)).toHaveCount(10)
    await expect(page.getByRole('button', { name: 'Page 3' })).toBeVisible()
  })

  test('the table is framed, numbers its rows across pages and shows name initials', async ({
    page,
  }) => {
    await mockPatientsApi(page)
    await page.goto('/clinic/patients')
    await expect(rows(page)).toHaveCount(20)

    const table = page.getByRole('table', { name: 'Patients' })
    const frame = table.locator('xpath=ancestor::div[contains(@class, "rounded-lg")][1]')
    await expect(frame).toHaveCSS('border-top-width', '1px')
    // A line between columns, none after the last one.
    const cells = rows(page).first().locator('td')
    await expect(cells.first()).toHaveCSS('border-inline-end-width', '1px')
    await expect(cells.last()).toHaveCSS('border-inline-end-width', '0px')

    await expect(cells.first()).toHaveText('1')
    await expect(rows(page).nth(19).locator('td').first()).toHaveText('20')
    // "Patient 01" → "P0": the first letter of each of the first two words.
    await expect(rows(page).first().locator('[data-slot="avatar"]')).toHaveText('P0')

    // Page 2 goes on counting.
    await page.getByRole('button', { name: 'Page 2' }).click()
    await expect(rows(page)).toHaveCount(5)
    await expect(rows(page).first().locator('td').first()).toHaveText('21')
  })

  test('finds a patient by combining name, mother, phone and date of birth', async ({ page }) => {
    const api = await mockPatientsApi(page)
    await page.goto('/clinic/patients')
    await expect(rows(page)).toHaveCount(20)
    const lookup = page.getByRole('search', { name: 'Find a patient' })

    // Words in any order.
    await lookup.getByRole('searchbox', { name: 'Full name' }).fill('01 patient')
    await expect(page).toHaveURL(/fullName=01\+patient/)
    await expect(rows(page)).toHaveCount(1)
    await lookup.getByRole('searchbox', { name: 'Full name' }).fill('patient')
    await expect(rows(page)).toHaveCount(20)
    await expect(page.getByText('Showing 1–20 of 25')).toBeVisible()

    await lookup.getByRole('searchbox', { name: "Mother's name" }).fill('huda')
    await expect(page).toHaveURL(/motherName=huda/)
    await expect(rows(page)).toHaveCount(3)

    await lookup.getByRole('searchbox', { name: 'Phone' }).fill('234')
    await expect(rows(page)).toHaveCount(2) // patients 01 and 03

    await pickBirthDate(page, lookup.getByLabel('Date of birth'), '1990-04-02')
    await expect(page).toHaveURL(/dateOfBirth=1990-04-02/)
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first()).toContainText('Patient 01')

    const last = api.lastListQuery()
    expect(last?.get('fullName')).toBe('patient')
    expect(last?.get('motherName')).toBe('huda')
    expect(last?.get('phone')).toBe('234')
    expect(last?.get('dateOfBirth')).toBe('1990-04-02')

    await page.getByRole('button', { name: 'Clear' }).click()
    await expect(page).toHaveURL(/\/clinic\/patients$/)
    await expect(rows(page)).toHaveCount(20)
    await expect(lookup.getByRole('searchbox', { name: 'Full name' })).toHaveValue('')
    await expect(lookup.getByLabel('Date of birth')).toContainText('Select date')

    await lookup.getByRole('searchbox', { name: 'Phone' }).fill('555')
    await expect(page.getByText('No patients match these filters.')).toBeVisible()
  })

  test('has no blood type, doctor or visits filters', async ({ page }) => {
    await mockPatientsApi(page)
    await page.goto('/clinic/patients')
    await expect(rows(page)).toHaveCount(20)
    for (const name of ['Blood', 'Doctor', 'Visits']) {
      await expect(page.getByRole('combobox', { name })).toHaveCount(0)
    }
  })

  test('a row opens the patient with main info and visits; back keeps the list state', async ({
    page,
  }) => {
    await mockPatientsApi(page)
    await page.goto('/clinic/patients?fullName=patient+01')
    await rows(page).first().click()

    await expect(page).toHaveURL(/\/clinic\/patients\/p1$/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Patient 01')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('F-001')

    const info = page.locator('[data-slot="card"]', {
      has: page.getByRole('heading', { name: 'Main information' }),
    })
    await expect(info).toContainText('0991 234 567')
    await expect(info).toContainText('Huda')
    await expect(info).toContainText('36 years')
    await expect(info).toContainText('A+')

    const summary = page.getByRole('region', { name: 'Visit summary' })
    await expect(summary).toContainText('Total visits')
    await expect(summary).toContainText('12')

    // Each section is a tab; the open one is kept in the URL.
    const tabs = page.getByRole('tablist', { name: 'Patient sections' })
    await expect(tabs.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await tabs.getByRole('tab', { name: 'Visits' }).click()
    await expect(page).toHaveURL(/\/clinic\/patients\/p1\?tab=visits$/)
    await expect(summary).toBeHidden()
    await page.reload()
    await expect(tabs.getByRole('tab', { name: 'Visits' })).toHaveAttribute('aria-selected', 'true')

    const visitRows = page.getByRole('table', { name: 'Visits' }).locator('tbody tr')
    await expect(visitRows).toHaveCount(10)
    await expect(visitRows.first()).toContainText('Dr. Sami')
    await expect(visitRows.first()).toContainText('Pending')
    await expect(page.getByText('Showing 1–10 of 12')).toBeVisible()

    await page.getByRole('button', { name: 'Page 2' }).click()
    await expect(visitRows).toHaveCount(2)
    await expect(visitRows.last()).toContainText('First check-up')

    await page.getByRole('combobox', { name: 'Status' }).click()
    await page.getByRole('option', { name: 'Missed' }).click()
    await expect(page).toHaveURL(/status=MISSED/)
    await expect(visitRows).toHaveCount(3)

    // Reset clears the visits filters but stays on the tab.
    await page.getByRole('button', { name: 'Reset' }).click()
    await expect(page).toHaveURL(/\/clinic\/patients\/p1\?tab=visits$/)
    await expect(visitRows).toHaveCount(10)

    await page.getByRole('link', { name: 'All patients' }).click()
    await expect(page).toHaveURL(/\/clinic\/patients\?fullName=patient\+01$/)
    await expect(page.getByRole('searchbox', { name: 'Full name' })).toHaveValue('patient 01')
  })

  test('edits the patient from the details page; a taken file number keeps the dialog open', async ({
    page,
  }) => {
    const api = await mockPatientsApi(page)
    await page.goto('/clinic/patients/p1')
    await page.getByRole('button', { name: 'Edit patient' }).click()

    const dialog = page.getByRole('dialog', { name: 'Edit patient' })
    await expect(dialog.getByLabel('Full name')).toHaveValue('Patient 01')
    // A filled birth date opens on its month; future years can't be picked.
    await expect(dialog.getByLabel('Date of birth')).toContainText('April 2nd, 1990')
    await dialog.getByLabel('Date of birth').click()
    const picker = birthDatePicker(page)
    await expect(picker.getByRole('grid', { name: 'April 1990' })).toBeVisible()
    await picker.getByRole('list', { name: 'Steps' }).getByRole('button', { name: '1990' }).click()
    await picker.getByRole('button', { name: 'Later years' }).click()
    await picker.getByRole('button', { name: 'Later years' }).click()
    const years = picker.getByRole('group', { name: 'Year' })
    await expect(years.getByRole('button', { name: '2026', exact: true })).toBeEnabled()
    await expect(years.getByRole('button', { name: '2027', exact: true })).toBeDisabled()
    await expect(picker.getByRole('button', { name: 'Later years' })).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(picker).toBeHidden()

    await pickBirthDate(page, dialog.getByLabel('Date of birth'), '1990-04-03')
    await dialog.getByLabel('File no.').fill('f-002')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('A patient with this file number already exists')).toBeVisible()
    await expect(dialog).toBeVisible()

    await dialog.getByLabel('File no.').fill('F-001')
    await dialog.getByLabel('Full name').fill('Patient 01 Renamed')
    await dialog.getByLabel('Phone').fill('')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toBeHidden()
    expect(api.patches.at(-1)).toMatchObject({
      fullName: 'Patient 01 Renamed',
      fileNumber: 'F-001',
      phone: null,
      dateOfBirth: '1990-04-03',
    })
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Patient 01 Renamed')
  })

  test('deletes the patient after typing the word and holding the button, back to the list', async ({
    page,
  }) => {
    const api = await mockPatientsApi(page)
    await page.goto('/clinic/patients?fullName=patient+01')
    await rows(page).first().click()
    await page.getByRole('button', { name: 'Delete patient' }).click()

    const dialog = page.getByRole('alertdialog', { name: 'Delete Patient 01?' })
    await expect(dialog).toContainText('Their appointments: 12')
    await expect(dialog).toContainText('All their works, with their items, teeth and payments')
    await expect(dialog).toContainText('Days already settled with a doctor will show as changed.')
    await confirmHoldToDelete(dialog, 'Delete patient')

    await expect(page.getByText('Patient deleted')).toBeVisible()
    // Back on the list it came from, which no longer has them.
    await expect(page).toHaveURL(/\/clinic\/patients\?fullName=patient\+01$/)
    expect([...api.deleted]).toEqual(['p1'])
    await expect(page.getByText('No patients match these filters.')).toBeVisible()
  })

  test('the calendar icon of a row opens a new appointment for that patient', async ({ page }) => {
    await mockPatientsApi(page)
    const created: Array<Record<string, unknown>> = []
    await page.route(/\/api\/v1\/appointments(\/.*)?(\?.*)?$/, async (route: Route) => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>
        created.push(body)
        return route.fulfill({
          status: 201,
          json: {
            ...body,
            id: 'a-new',
            notes: null,
            patient: { id: 'p1', fullName: 'Patient 01', fileNumber: 'F-001' },
            doctor: { id: 'd1', name: 'Dr. Sami' },
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
          },
        })
      }
      const lookups = route.request().url().includes('/lookups/doctors')
      return route.fulfill({ json: { data: lookups ? [{ id: 'd1', name: 'Dr. Sami' }] : [] } })
    })
    await page.goto('/clinic/patients?fullName=patient+01')
    await page.getByRole('button', { name: 'New appointment for Patient 01' }).click()

    // The doctors first; the chosen doctor's calendar opens with the new appointment.
    await expect(page).toHaveURL(/\/clinic\/appointments$/)
    await expect(page.getByText('New appointment for Patient 01: choose the doctor.')).toBeVisible()
    await page
      .getByRole('list', { name: 'Doctors' })
      .getByRole('button', { name: /Dr\. Sami/ })
      .click()
    await expect(page).toHaveURL(/\/clinic\/appointments\/d1$/)
    const dialog = sidePanel(page)
    await expect(dialog.getByRole('heading', { name: 'New appointment' })).toBeVisible()
    await expect(dialog).toContainText('Patient 01')
    await expect(dialog).toContainText('#F-001')
    await expect(dialog.getByRole('button', { name: 'Change patient' })).toBeVisible()
    await expect(dialog.locator('#appointment-doctor')).toContainText('Dr. Sami')

    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog).toBeHidden()
    await expect.poll(() => created.at(-1)?.patientId).toBe('p1')

    // The request is used once: a reload shows the calendar without the side panel.
    await page.reload()
    await expect(page.getByTestId('appointments-calendar')).toBeVisible()
    await expect(sidePanel(page)).toBeHidden()
  })

  test('the pencil of a row edits the patient in place and can deactivate them', async ({
    page,
  }) => {
    const api = await mockPatientsApi(page)
    await page.goto('/clinic/patients?fullName=patient+01')
    await expect(rows(page)).toHaveCount(1)

    await page.getByRole('button', { name: 'Edit Patient 01' }).click()
    await expect(page).toHaveURL(/\/clinic\/patients\?fullName=patient\+01$/)
    const dialog = page.getByRole('dialog', { name: 'Edit patient' })
    await expect(dialog.getByLabel('Full name')).toHaveValue('Patient 01')
    const active = dialog.getByRole('switch', { name: 'Active' })
    await expect(active).toBeChecked()

    // A phone that is too long says so under the field, and nothing is sent.
    const sent = api.patches.length
    await dialog.getByLabel('Phone').fill('0'.repeat(41))
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog.getByText('Phone is too long')).toBeVisible()
    expect(api.patches).toHaveLength(sent)

    // A plain correction doesn't send the flag.
    await dialog.getByLabel('Phone').fill('0991 000 000')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toBeHidden()
    expect(api.patches.at(-1)).not.toHaveProperty('isActive')

    await page.getByRole('button', { name: 'Edit Patient 01' }).click()
    await expect(dialog.locator('[data-notice="deactivate-balance"]')).toHaveCount(0)
    await dialog.getByRole('switch', { name: 'Active' }).click()
    // Patient 01 still owes $40: turning them off says so before saving.
    await expect(dialog.locator('[data-notice="deactivate-balance"]')).toContainText(
      'Still to pay: $40',
    )
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toBeHidden()
    expect(api.patches.at(-1)).toMatchObject({ isActive: false })
    // Inactive patients leave the default list.
    await expect(page.getByText('No patients match these filters.')).toBeVisible()
  })

  test('inactive patients show only under the Show filter and cannot be scheduled', async ({
    page,
  }) => {
    const api = await mockPatientsApi(page)
    await page.goto('/clinic/patients')
    await expect(page.getByText('Showing 1–20 of 25')).toBeVisible()
    expect(api.lastListQuery()?.get('status')).toBe('active')

    await page.getByRole('combobox', { name: 'Show' }).click()
    await page.getByRole('option', { name: 'Inactive' }).click()
    await expect(page).toHaveURL(/status=inactive/)
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first()).toContainText('Patient 26')
    await expect(rows(page).first()).toContainText('Inactive')
    await expect(rows(page).first()).toHaveAttribute('data-inactive', '')
    await expect(
      page.getByRole('button', { name: 'New appointment for Patient 26' }),
    ).toBeDisabled()

    await page.getByRole('combobox', { name: 'Show' }).click()
    await page.getByRole('option', { name: 'All' }).click()
    await expect(page.getByText('Showing 1–20 of 26')).toBeVisible()

    // The details page marks them too.
    await page.goto('/clinic/patients/p26')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Inactive')
  })

  test('rows are yellow when the patient owes money and blue when a refund is due', async ({
    page,
  }) => {
    await mockPatientsApi(page)
    await page.goto('/clinic/patients')
    await expect(rows(page)).toHaveCount(20)

    await expect(rows(page).nth(0)).toHaveAttribute('data-balance', 'due')
    await expect(rows(page).nth(0)).toContainText('Owes $40')
    await expect(rows(page).nth(1)).toHaveAttribute('data-balance', 'refund')
    await expect(rows(page).nth(1)).toContainText('Refund $15')
    await expect(rows(page).nth(2)).toHaveAttribute('data-balance', 'settled')
  })

  test('the overview shows the balance of the patient', async ({ page }) => {
    await mockPatientsApi(page)
    await page.goto('/clinic/patients/p1')

    const info = page.locator('[data-slot="card"]', {
      has: page.getByRole('heading', { name: 'Main information' }),
    })
    await expect(info).toHaveAttribute('data-balance', 'due')
    await expect(info).toContainText('Left to pay')
    await expect(info).toContainText('$40')
  })

  test('the works tab lists the works at the side and shows the chosen one with its timeline', async ({
    page,
  }) => {
    await mockPatientsApi(page)
    await page.route(/\/api\/v1\/works\/(w\d)(\?.*)?$/, (route) => {
      const id = new URL(route.request().url()).pathname.split('/').pop()
      return route.fulfill({ json: works.find((w) => w.id === id) })
    })
    await page.route(/\/api\/v1\/works\/w\d\/payments(\?.*)?$/, (route) =>
      route.fulfill({ json: { data: [], meta: { page: 1, limit: 20, total: 0 } } }),
    )
    // w1: opened and done in an appointment on Dec 1 (with a payment), more teeth added on Dec 10,
    // one more appointment to come after today (Dec 22). w2: only its opening day.
    const visit = (id: string, date: string, status: 'COMPLETED' | 'PENDING') => ({
      kind: 'visit',
      appointment: {
        id,
        date,
        startTime: '09:00',
        endTime: '09:30',
        status,
        notes: null,
        doctor: { id: 'd1', name: 'Dr. Sami' },
      },
    })
    const timelines: Record<string, unknown> = {
      w1: {
        workId: 'w1',
        days: [
          {
            date: '2026-12-01',
            paidToDate: 60,
            events: [
              {
                kind: 'opened',
                at: '2026-12-01T08:00:00.000Z',
                items: [
                  { workCategory: { id: 'c1', name: 'Filling' }, teeth: ['16'], isNew: true },
                ],
              },
              visit('a1', '2026-12-01', 'COMPLETED'),
              {
                kind: 'payment',
                payment: {
                  id: 'pay1',
                  workId: 'w1',
                  type: 'PAYMENT',
                  amount: 60,
                  paidAt: '2026-12-01',
                  notes: 'Cash',
                  createdAt: '',
                  updatedAt: '',
                },
              },
            ],
          },
          {
            date: '2026-12-10',
            paidToDate: 60,
            events: [
              {
                kind: 'items-added',
                items: [
                  { workCategory: { id: 'c1', name: 'Filling' }, teeth: ['17'], isNew: false },
                  { workCategory: { id: 'c3', name: 'Crown' }, teeth: [], isNew: true },
                ],
              },
            ],
          },
          { date: '2026-12-28', paidToDate: 60, events: [visit('a2', '2026-12-28', 'PENDING')] },
        ],
      },
      w2: {
        workId: 'w2',
        days: [
          {
            date: '2026-12-05',
            paidToDate: 0,
            events: [
              {
                kind: 'opened',
                at: '2026-12-05T08:00:00.000Z',
                items: [{ workCategory: { id: 'c2', name: 'Cleaning' }, teeth: [], isNew: true }],
              },
            ],
          },
        ],
      },
    }
    await page.route(/\/api\/v1\/works\/(w\d)\/timeline(\?.*)?$/, (route) => {
      const id = new URL(route.request().url()).pathname.split('/').at(-2)!
      return route.fulfill({ json: timelines[id] })
    })
    await page.goto('/clinic/patients/p1?tab=works')

    const list = page.getByRole('list', { name: 'Works of this patient' }).getByRole('button')
    await expect(list).toHaveCount(2)
    await expect(list.nth(0)).toHaveAttribute('data-balance', 'due')
    await expect(list.nth(0)).toContainText('To pay $40')
    await expect(list.nth(1)).toHaveAttribute('data-balance', 'settled')
    // Nothing chosen yet: the first work is shown.
    await expect(list.nth(0)).toHaveAttribute('aria-current', 'true')

    const body = page.locator('[data-slot="card"]', { has: page.locator('#work-body-title') })
    await expect(body.getByRole('heading', { level: 2 })).toContainText('Filling')
    await expect(body.getByRole('list', { name: 'Works', exact: true })).toContainText('Filling')
    await expect(body).toContainText('Left to pay')

    // One tab per section: the items first; the timeline and payments are one click away.
    const sections = body.getByRole('tablist', { name: 'Sections of this work' })
    await expect(sections.getByRole('tab')).toHaveText(['Items', 'Timeline', 'Payments'])
    await expect(sections.getByRole('tab', { name: 'Items' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    const timeline = body.getByRole('list', { name: 'Timeline of this work' })
    await expect(timeline).toHaveCount(0)
    await sections.getByRole('tab', { name: 'Timeline' }).click()
    await expect(page).toHaveURL(/tab=works&section=timeline$/)
    const days = timeline.locator(':scope > li')
    // Newest first: the appointment still to come, "now" (where the money stands), Dec 10 with the
    // items added that day, then Dec 1 with its events newest first (payment, appointment, opened).
    await expect(days).toHaveCount(4)
    await expect(days.nth(0)).toHaveAttribute('data-date', '2026-12-28')
    await expect(days.nth(0)).toContainText('Upcoming')
    await expect(days.nth(0)).toContainText('Pending')
    await expect(days.nth(1)).toHaveAttribute('data-now', '')
    await expect(days.nth(1)).toContainText('Left to pay $40')
    const added = days.nth(2).locator('[data-event="items-added"]')
    await expect(days.nth(2)).toHaveAttribute('data-date', '2026-12-10')
    await expect(added).toContainText('Items added')
    await expect(added).toContainText('Filling · more teeth')
    await expect(added).toContainText('Crown')
    await expect(days.nth(3)).toHaveAttribute('data-date', '2026-12-01')
    const events = days.nth(3).locator('[data-event]')
    await expect(events).toHaveCount(3)
    await expect(events.nth(0)).toHaveAttribute('data-event', 'PAYMENT')
    await expect(events.nth(0)).toContainText('+$60')
    await expect(events.nth(0)).toContainText('Cash')
    await expect(events.nth(1)).toContainText('Completed')
    await expect(events.nth(2)).toContainText('Work opened')
    // The opening day lists what was done that day (the teeth of Dec 10 show on Dec 10).
    await expect(events.nth(2)).toContainText('Filling')
    await expect(events.nth(2)).not.toContainText('17')
    await expect(timeline).not.toContainText('Paid so far')

    // Choosing another work shows it on the same tab; both are in the URL and survive a reload.
    await list.nth(1).click()
    await expect(page).toHaveURL(/tab=works&section=timeline&work=w2$/)
    await expect(list.nth(1)).toHaveAttribute('aria-current', 'true')
    await expect(body.getByRole('heading', { level: 2 })).toContainText('Cleaning')
    await expect(timeline.locator(':scope > li')).toHaveCount(2)
    await expect(timeline).toContainText('Fully paid')
    await page.reload()
    await expect(body.getByRole('heading', { level: 2 })).toContainText('Cleaning')
    await expect(timeline.locator(':scope > li')).toHaveCount(2)
  })

  test('a patient without visits shows an empty visits table', async ({ page }) => {
    await mockPatientsApi(page)
    await page.goto('/clinic/patients/p2')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Patient 02')
    await page.getByRole('tab', { name: 'Visits' }).click()
    await expect(page.getByText('No visits match these filters.')).toBeVisible()
    await expect(page.getByText('No records')).toBeVisible()
  })

  test('an unknown patient shows not found with a way back', async ({ page }) => {
    await mockPatientsApi(page)
    await page.goto('/clinic/patients/nope')
    await expect(page.getByText('Patient not found')).toBeVisible()
    await page.getByRole('link', { name: 'All patients' }).click()
    await expect(page).toHaveURL(/\/clinic\/patients$/)
  })
})
