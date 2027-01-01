import { expect, type Locator, type Page, type Route, test } from '@playwright/test'

import { type CalendarBlock, occurrenceDates } from '../../../shared/src/calendar-blocks'
import { openSection, sidePanel } from './helpers/sidePanel'

/**
 * Free / unavailable time on the appointments calendar: created from the side panel's
 * "Free time" tab, once or repeating; a repeating one is edited or deleted for this event, this
 * and following, or all. The API is a small fake in the browser (it expands series with the
 * shared repeat rule); the clock is fixed to Tue 2026-12-22, so the week is Sun 20 – Sat 26.
 */

const NOW = new Date(2026, 11, 22, 10, 0)
const DOCTORS = [{ id: 'd1', name: 'Dr. Rami' }]

function seedBlock(overrides: Partial<CalendarBlock>): CalendarBlock {
  return {
    id: 'b1',
    kind: 'FREE',
    title: 'Lunch break',
    doctor: null,
    date: '2026-12-01',
    startTime: '13:00',
    endTime: '14:00',
    repeat: 'DAILY',
    interval: 1,
    weekDays: [],
    repeatUntil: null,
    skipDates: [],
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...overrides,
  }
}

type Sent = { method: string; url: URL; body: Record<string, unknown> | null }

async function mockApi(page: Page, initial: CalendarBlock[] = []) {
  const blocks = new Map(initial.map((b) => [b.id, b]))
  const sent: Sent[] = []
  let seq = 0
  await page.route('**/api/v1/appointments/lookups/doctors', (route) =>
    route.fulfill({ json: { data: DOCTORS } }),
  )
  await page.route(/\/api\/v1\/appointments(\?.*)?$/, (route) =>
    route.fulfill({ json: { data: [] } }),
  )
  await page.route(/\/api\/v1\/calendar-blocks(\/[^/?]+)?(\?.*)?$/, async (route: Route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (req.method() === 'GET') {
      const from = url.searchParams.get('from')!
      const to = url.searchParams.get('to')!
      // Like the API: a doctor's calendar gets their blocks and the whole clinic's.
      const doctorId = url.searchParams.get('doctorId')
      const data = [...blocks.values()]
        .filter((block) => !doctorId || !block.doctor || block.doctor.id === doctorId)
        .flatMap((block) => occurrenceDates(block, from, to).map((date) => ({ date, block })))
      return route.fulfill({ json: { data } })
    }
    const body = req.method() === 'DELETE' ? null : (req.postDataJSON() as Record<string, unknown>)
    sent.push({ method: req.method(), url, body })
    const id = url.pathname.split('/calendar-blocks/')[1]
    if (req.method() === 'POST') {
      const { doctorId, ...fields } = body as Partial<CalendarBlock> & { doctorId: string | null }
      const block = seedBlock({
        ...fields,
        doctor: DOCTORS.find((d) => d.id === doctorId) ?? null,
        id: `srv-${++seq}`,
      })
      blocks.set(block.id, block)
      return route.fulfill({ status: 201, json: block })
    }
    const current = blocks.get(id!)!
    if (req.method() === 'DELETE') {
      const date = url.searchParams.get('date')
      if (url.searchParams.get('scope') === 'this' && date) {
        blocks.set(current.id, { ...current, skipDates: [...current.skipDates, date] })
      } else {
        blocks.delete(current.id)
      }
      return route.fulfill({ status: 204 })
    }
    // PATCH: enough of the real rules for what the screen shows next.
    const { scope, occurrenceDate, ...changes } = body as Record<string, unknown>
    if (scope === 'this') {
      blocks.set(current.id, {
        ...current,
        skipDates: [...current.skipDates, occurrenceDate as string],
      })
      const one = seedBlock({ ...current, ...changes, id: `srv-${++seq}`, repeat: 'NONE' })
      blocks.set(one.id, one)
      return route.fulfill({ json: one })
    }
    const updated = { ...current, ...(changes as Partial<CalendarBlock>) }
    blocks.set(current.id, updated)
    return route.fulfill({ json: updated })
  })
  return { sent }
}

async function openCalendar(page: Page) {
  await page.clock.setFixedTime(NOW)
  await page.goto('/clinic/appointments/d1')
  await expect(page.getByText('December 2026')).toBeVisible()
}

async function centerOf(locator: Locator) {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Horizontal distance between two day columns, from their weekday headers. */
async function dayOffset(page: Page, fromDay: string, toDay: string) {
  const header = page.getByTestId('appointments-calendar')
  const a = await centerOf(header.getByText(fromDay, { exact: true }))
  const b = await centerOf(header.getByText(toDay, { exact: true }))
  return b.x - a.x
}

async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 8 })
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 })
  await page.mouse.up()
}

const calendar = (page: Page) => page.getByTestId('appointments-calendar')
const blockEvents = (page: Page, title: string) =>
  calendar(page).getByRole('button').filter({ hasText: title })

test.describe('calendar: free time blocks', () => {
  test('adds repeating free time from the new entry panel (every work day)', async ({ page }) => {
    const { sent } = await mockApi(page)
    await openCalendar(page)

    await page.getByRole('button', { name: 'New appointment' }).click()
    const dialog = sidePanel(page)
    await openSection(dialog, 'Time and doctor')
    await dialog.getByLabel('Start').fill('13:00')
    await dialog.getByLabel('End').fill('14:00')
    // Switching swaps the form in the same panel (no close + reopen), keeping the typed times.
    const before = await dialog.elementHandle()
    await dialog.getByRole('tab', { name: 'Free time' }).click()
    await expect(dialog.getByRole('heading', { name: 'New free time' })).toBeVisible()
    expect(await before!.evaluate((el) => el.isConnected)).toBe(true)
    await expect(dialog.getByLabel('Start')).toHaveValue('13:00')
    // And back again.
    await dialog.getByRole('tab', { name: 'Appointment' }).click()
    await expect(dialog.getByRole('heading', { name: 'New appointment' })).toBeVisible()
    await expect(dialog.getByLabel('End')).toHaveValue('14:00')
    await dialog.getByRole('tab', { name: 'Free time' }).click()
    expect(await before!.evaluate((el) => el.isConnected)).toBe(true)

    await dialog.getByLabel('Title').fill('Lunch break')
    await dialog.locator('#block-repeat').click()
    await page.getByRole('option', { name: 'Every work day (Mon–Fri)' }).click()
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog).toBeHidden()

    expect(sent[0]!.body).toMatchObject({
      kind: 'FREE',
      title: 'Lunch break',
      doctorId: null,
      startTime: '13:00',
      endTime: '14:00',
      repeat: 'WEEKLY',
      interval: 1,
      weekDays: [1, 2, 3, 4, 5],
      repeatUntil: null,
    })
    // From its first day (today, Tue 22) to Fri 25: not before it, nor on the weekend (Sat–Sun).
    await expect(blockEvents(page, 'Lunch break')).toHaveCount(4)
  })

  test('custom: every 2 weeks on chosen days, with an end date', async ({ page }) => {
    const { sent } = await mockApi(page)
    await openCalendar(page)

    await page.getByRole('button', { name: 'New appointment' }).click()
    const dialog = sidePanel(page)
    await dialog.getByRole('tab', { name: 'Free time' }).click()
    await dialog.locator('#block-kind').click()
    await page.getByRole('option', { name: 'Unavailable' }).click()
    await dialog.locator('#block-doctor').click()
    await page.getByRole('option', { name: 'Dr. Rami' }).click()
    await dialog.locator('#block-repeat').click()
    await page.getByRole('option', { name: 'Custom…' }).click()
    await expect(dialog.locator('#block-unit')).toContainText('weeks')
    await dialog.getByLabel('Repeat every').fill('0')
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog.getByText('Enter a number from 1 to 99')).toBeVisible()
    await dialog.getByLabel('Repeat every').fill('2')
    // The chosen date's week day (Tuesday) is pre-selected: unselect it → an error.
    await dialog.getByRole('button', { name: 'Tuesday' }).click()
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog.getByText('Choose at least one day')).toBeVisible()
    await dialog.getByRole('button', { name: 'Monday' }).click()
    await dialog.getByRole('button', { name: 'Wednesday' }).click()
    await dialog.locator('#block-ends').click()
    await page.getByRole('option', { name: 'On a date' }).click()
    await dialog.getByLabel('End date').fill('2027-01-31')
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog).toBeHidden()

    expect(sent[0]!.body).toMatchObject({
      kind: 'UNAVAILABLE',
      title: null,
      doctorId: 'd1',
      repeat: 'WEEKLY',
      interval: 2,
      weekDays: [1, 3],
      repeatUntil: '2027-01-31',
    })
    // Untitled: shown by its type and doctor. Mon 21 is before its first day: only Wed 23.
    await expect(blockEvents(page, 'Unavailable · Dr. Rami')).toHaveCount(1)
  })

  test('edits one day of a repeating block, then deletes all of it', async ({ page }) => {
    const { sent } = await mockApi(page, [seedBlock({})])
    await openCalendar(page)
    await expect(blockEvents(page, 'Lunch break')).toHaveCount(7)

    // Wednesday's occurrence (the 4th day of the week shown).
    await blockEvents(page, 'Lunch break').nth(3).click()
    const dialog = sidePanel(page)
    await expect(dialog.getByRole('heading', { name: 'Edit free time' })).toBeVisible()
    // No "appointment / free time" switch when editing.
    await expect(dialog.getByRole('tab')).toHaveCount(0)
    await expect(dialog.getByRole('radio', { name: 'This event' })).toBeChecked()
    await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue('2026-12-23')
    // The repeat applies to following / all events only.
    await expect(
      dialog.getByText('Repeat settings apply to the following or all events.'),
    ).toBeVisible()

    await dialog.getByLabel('Title').fill('Staff meeting')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toBeHidden()
    expect(sent[0]!.body).toEqual({
      kind: 'FREE',
      title: 'Staff meeting',
      doctorId: null,
      date: '2026-12-23',
      startTime: '13:00',
      endTime: '14:00',
      scope: 'this',
      occurrenceDate: '2026-12-23',
    })
    await expect(blockEvents(page, 'Lunch break')).toHaveCount(6)
    await expect(blockEvents(page, 'Staff meeting')).toHaveCount(1)

    // A new date for all events moves the series by as many days; its repeat is left as is.
    await blockEvents(page, 'Lunch break').first().click()
    await dialog.getByRole('radio', { name: 'All events' }).click()
    await dialog.getByLabel('Date', { exact: true }).fill('2026-12-21')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toBeHidden()
    expect(sent[1]!.body).toEqual({
      kind: 'FREE',
      title: 'Lunch break',
      doctorId: null,
      date: '2026-12-21',
      startTime: '13:00',
      endTime: '14:00',
      scope: 'all',
      occurrenceDate: '2026-12-20',
    })

    await blockEvents(page, 'Lunch break').first().click()
    await dialog.getByRole('radio', { name: 'All events' }).click()
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await dialog.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(dialog).toBeHidden()
    const removed = sent[2]!
    expect(removed.method).toBe('DELETE')
    expect(removed.url.search).toBe('?scope=all&date=2026-12-21')
    await expect(blockEvents(page, 'Lunch break')).toHaveCount(0)
  })

  test('dragging a repeating block asks which events move; Cancel puts it back', async ({
    page,
  }) => {
    const { sent } = await mockApi(page, [seedBlock({})])
    await openCalendar(page)
    const wednesday = () => blockEvents(page, 'Lunch break').nth(3)
    const oneDay = await dayOffset(page, 'Wed', 'Thu')

    await drag(page, await centerOf(wednesday()), oneDay, 0)
    const confirm = page.getByRole('dialog', { name: 'Move repeating time' })
    await expect(confirm).toBeVisible()
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(confirm).toBeHidden()
    expect(sent).toHaveLength(0)
    await expect(blockEvents(page, 'Lunch break')).toHaveCount(7)

    await drag(page, await centerOf(wednesday()), oneDay, 0)
    await confirm.getByRole('button', { name: 'All events' }).click()
    await expect(confirm).toBeHidden()
    await expect.poll(() => sent.length).toBe(1)
    expect(sent[0]!.body).toEqual({
      date: '2026-12-24',
      startTime: '13:00',
      endTime: '14:00',
      scope: 'all',
      occurrenceDate: '2026-12-23',
    })
  })

  test('the free time panel in Arabic, still on the right', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('clinic-locale', JSON.stringify({ state: { clinicLocale: 'ar' } })),
    )
    await mockApi(page)
    await page.clock.setFixedTime(NOW)
    await page.goto('/clinic/appointments/d1')
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')

    await page.getByRole('button', { name: 'موعد جديد' }).click()
    const dialog = sidePanel(page, 'تفاصيل التقويم')
    // The clinic keeps the panel on the physical right in Arabic too, beside the calendar.
    const panelBox = (await dialog.boundingBox())!
    const calBox = (await calendar(page).boundingBox())!
    expect(panelBox.x).toBeGreaterThanOrEqual(calBox.x + calBox.width - 1)
    await dialog.getByRole('tab', { name: 'وقت فراغ' }).click()
    await expect(dialog.getByRole('heading', { name: 'وقت فراغ جديد' })).toBeVisible()
    await dialog.locator('#block-repeat').click()
    await expect(page.getByRole('option', { name: 'كل يوم' })).toBeVisible()
  })
})
