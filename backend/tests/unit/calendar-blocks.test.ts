import { describe, expect, it } from 'vitest'

import { AppError } from '../../src/errors/app-error.js'
import type {
  BlockPlan,
  CalendarBlocksRepository,
} from '../../src/modules/calendar-blocks/calendar-blocks.repository.js'
import type { CreateCalendarBlockBody } from '../../src/modules/calendar-blocks/calendar-blocks.schema.js'
import { createCalendarBlocksService } from '../../src/modules/calendar-blocks/calendar-blocks.service.js'
import {
  addDays,
  type BlockRecurrence,
  type CalendarBlock,
  type CalendarBlockWrite,
  canShiftWeekly,
  occurrenceDates,
  type WeekDay,
  weekDayOf,
} from '../../src/modules/calendar-blocks/calendar-blocks.types.js'

const rule = (overrides: Partial<BlockRecurrence>): BlockRecurrence => ({
  date: '2026-01-01',
  repeat: 'NONE',
  interval: 1,
  weekDays: [],
  repeatUntil: null,
  skipDates: [],
  ...overrides,
})

describe('calendar block repeat rule', () => {
  it('knows the week day and moves days across months and years', () => {
    expect(weekDayOf('2026-12-25')).toBe(5) // a Friday
    expect(weekDayOf('1970-01-01')).toBe(4)
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
  })

  it('a once-only block occurs on its day only, if inside the range', () => {
    expect(occurrenceDates(rule({ date: '2026-01-05' }), '2026-01-01', '2026-02-01')).toEqual([
      '2026-01-05',
    ])
    expect(occurrenceDates(rule({ date: '2026-01-05' }), '2026-01-06', '2026-02-01')).toEqual([])
  })

  it('daily: from its first day, up to the end (inclusive), minus skipped days', () => {
    const daily = rule({
      date: '2026-01-03',
      repeat: 'DAILY',
      repeatUntil: '2026-01-07',
      skipDates: ['2026-01-05'],
    })
    expect(occurrenceDates(daily, '2026-01-01', '2026-01-31')).toEqual([
      '2026-01-03',
      '2026-01-04',
      '2026-01-06',
      '2026-01-07',
    ])
    // `to` is exclusive.
    expect(occurrenceDates(daily, '2026-01-01', '2026-01-04')).toEqual(['2026-01-03'])
  })

  it('weekly: on the chosen week days (work days, weekend, any set)', () => {
    const weekend = rule({ date: '2026-12-01', repeat: 'WEEKLY', weekDays: [5, 6] })
    expect(occurrenceDates(weekend, '2026-12-20', '2026-12-28')).toEqual([
      '2026-12-25',
      '2026-12-26',
    ])
  })

  it('every N days / weeks / months / years, counted from the first day', () => {
    const range = (r: Partial<BlockRecurrence>, from: string, to: string) =>
      occurrenceDates(rule(r), from, to)
    expect(range({ repeat: 'DAILY', interval: 3 }, '2026-01-01', '2026-01-11')).toEqual([
      '2026-01-01',
      '2026-01-04',
      '2026-01-07',
      '2026-01-10',
    ])
    // Thu 2026-01-01; every 2 weeks on Mon + Thu: its own week, then every other week.
    expect(
      range({ repeat: 'WEEKLY', interval: 2, weekDays: [1, 4] }, '2026-01-01', '2026-01-23'),
    ).toEqual(['2026-01-01', '2026-01-12', '2026-01-15'])
    expect(range({ repeat: 'MONTHLY', interval: 2 }, '2026-01-01', '2026-07-01')).toEqual([
      '2026-01-01',
      '2026-03-01',
      '2026-05-01',
    ])
    expect(range({ repeat: 'YEARLY', interval: 2 }, '2026-01-01', '2031-01-01')).toEqual([
      '2026-01-01',
      '2028-01-01',
      '2030-01-01',
    ])
  })

  it('monthly on its day (months without it are skipped); yearly on its date', () => {
    const monthly = rule({ date: '2026-01-31', repeat: 'MONTHLY' })
    expect(occurrenceDates(monthly, '2026-01-01', '2026-05-01')).toEqual([
      '2026-01-31',
      '2026-03-31',
    ])
    const leap = rule({ date: '2024-02-29', repeat: 'YEARLY' })
    expect(occurrenceDates(leap, '2025-01-01', '2028-12-31')).toEqual(['2028-02-29'])
  })

  it('every 2 weeks on the weekend gives whole weekends (weeks start on Saturday)', () => {
    // Sat 2027-01-02: Sat + Sun together, every other week.
    const weekend = rule({ date: '2027-01-02', repeat: 'WEEKLY', interval: 2, weekDays: [0, 6] })
    expect(occurrenceDates(weekend, '2027-01-01', '2027-02-01')).toEqual([
      '2027-01-02',
      '2027-01-03',
      '2027-01-16',
      '2027-01-17',
      '2027-01-30',
      '2027-01-31',
    ])
  })

  it('tells when a series every N weeks can move as a whole', () => {
    // Thu + Sat every 2 weeks: +1 day keeps both in the week; +2 pushes Sat (→ Mon) into the next.
    const series = { date: '2027-01-07', interval: 2, weekDays: [4, 6] as WeekDay[] }
    expect(canShiftWeekly(series, 1)).toBe(true)
    expect(canShiftWeekly(series, 2)).toBe(false)
    expect(canShiftWeekly(series, 7)).toBe(true)
    expect(canShiftWeekly({ ...series, interval: 1 }, 2)).toBe(true)
  })
})

/** In-memory repository: `apply` runs the plan like the real one (minus the lock). */
function fakeRepository(doctors = ['d1'], inactiveDoctors = ['d2']) {
  const rows = new Map<string, CalendarBlock>()
  let seq = 0
  const toBlock = (id: string, write: CalendarBlockWrite): CalendarBlock => ({
    id,
    kind: write.kind,
    title: write.title,
    doctor: write.doctorId ? { id: write.doctorId, name: 'Dr' } : null,
    date: write.date,
    startTime: write.startTime,
    endTime: write.endTime,
    repeat: write.repeat,
    interval: write.interval,
    weekDays: write.weekDays,
    repeatUntil: write.repeatUntil,
    skipDates: write.skipDates,
    createdAt: 'x',
    updatedAt: 'x',
  })
  const insert = (write: CalendarBlockWrite) => {
    const block = toBlock(`b${++seq}`, write)
    rows.set(block.id, block)
    return block
  }
  const repository: CalendarBlocksRepository = {
    findInRange: async () => [...rows.values()],
    create: async (write) => insert(write),
    apply: async (id, plan) => {
      const current = rows.get(id)
      if (!current) return null
      const steps: BlockPlan = plan(current)
      let updated: CalendarBlock | null = null
      if (steps.delete) rows.delete(id)
      else if (steps.update) rows.set(id, (updated = toBlock(id, steps.update)))
      const created = steps.create ? insert(steps.create) : null
      return { current, updated, created }
    },
    doctorState: async (id) =>
      doctors.includes(id) ? 'active' : inactiveDoctors.includes(id) ? 'inactive' : 'missing',
  }
  return { repository, rows }
}

const base: CreateCalendarBlockBody = {
  kind: 'FREE',
  title: null,
  doctorId: null,
  date: '2026-01-01',
  startTime: '13:00',
  endTime: '14:00',
  repeat: 'DAILY',
  interval: 1,
  weekDays: [],
  repeatUntil: null,
}

async function setup(overrides: Partial<typeof base> = {}) {
  const fake = fakeRepository()
  const service = createCalendarBlocksService(fake.repository)
  const block = await service.create({ ...base, ...overrides })
  const days = async (from = '2026-01-01', to = '2026-01-08') =>
    (await service.list({ from, to })).map((o) => `${o.date} ${o.block.startTime}`)
  return { ...fake, service, block, days }
}

const code = async (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: unknown) => (error instanceof AppError ? error.status : 'other'),
  )

describe('calendar blocks service', () => {
  it('lists each occurrence of the visible range in day order', async () => {
    const { days } = await setup({ repeatUntil: '2026-01-03' })
    expect(await days()).toEqual(['2026-01-01 13:00', '2026-01-02 13:00', '2026-01-03 13:00'])
  })

  it('refuses a weekly block without days, an end before the start, a missing doctor', async () => {
    const { service } = await setup()
    expect(await code(service.create({ ...base, repeat: 'WEEKLY', weekDays: [] }))).toBe(400)
    expect(await code(service.create({ ...base, repeatUntil: '2025-12-31' }))).toBe(400)
    expect(await code(service.create({ ...base, doctorId: 'nobody' }))).toBe(400)
    expect(await code(service.create({ ...base, doctorId: 'd2' }))).toBe(400) // inactive
    expect(await code(service.create({ ...base, startTime: '14:00', endTime: '13:00' }))).toBe(400)
  })

  it('a once-only block drops repeat fields it does not use', async () => {
    const { block } = await setup({ repeat: 'NONE', weekDays: [1], repeatUntil: '2026-02-01' })
    expect(block).toMatchObject({ repeat: 'NONE', weekDays: [], repeatUntil: null })
  })

  it('edit only this one: skipped in the series, written as a once-only block', async () => {
    const { service, block, days, rows } = await setup()
    const moved = await service.update(block.id, {
      scope: 'this',
      occurrenceDate: '2026-01-03',
      date: '2026-01-04',
      startTime: '15:00',
      endTime: '16:00',
    })
    expect(moved).toMatchObject({ repeat: 'NONE', date: '2026-01-04', startTime: '15:00' })
    expect(rows.get(block.id)!.skipDates).toEqual(['2026-01-03'])
    expect(await days('2026-01-02', '2026-01-05')).toEqual([
      '2026-01-02 13:00',
      '2026-01-04 13:00',
      '2026-01-04 15:00',
    ])
  })

  it('edit this and following: the series ends the day before, a new one carries on', async () => {
    const { service, block, days, rows } = await setup()
    const next = await service.update(block.id, {
      scope: 'following',
      occurrenceDate: '2026-01-03',
      startTime: '08:00',
      endTime: '09:00',
    })
    expect(rows.get(block.id)!.repeatUntil).toBe('2026-01-02')
    expect(next).toMatchObject({ date: '2026-01-03', repeat: 'DAILY', startTime: '08:00' })
    expect(await days('2026-01-01', '2026-01-05')).toEqual([
      '2026-01-01 13:00',
      '2026-01-02 13:00',
      '2026-01-03 08:00',
      '2026-01-04 08:00',
    ])
  })

  it('this and following from the first day edits the whole series', async () => {
    const { service, block, rows } = await setup()
    await service.update(block.id, {
      scope: 'following',
      occurrenceDate: '2026-01-01',
      title: 'Lunch',
    })
    expect(rows.size).toBe(1)
    expect(rows.get(block.id)!.title).toBe('Lunch')
  })

  it('edit all: changes the series, including its repeat', async () => {
    const { service, block, days } = await setup()
    await service.update(block.id, { scope: 'all', repeat: 'WEEKLY', weekDays: [5, 6] })
    expect(await days('2026-01-01', '2026-01-08')).toEqual(['2026-01-02 13:00', '2026-01-03 13:00'])
  })

  it('moving an occurrence of all events moves the series (days, week days, end, skips)', async () => {
    const { service, block, rows } = await setup({
      repeat: 'WEEKLY',
      weekDays: [1, 3], // Mon + Wed
      repeatUntil: '2026-01-31',
    })
    await service.remove(block.id, { scope: 'this', date: '2026-01-07' })
    // Mon 5 → Tue 6: one day later.
    await service.update(block.id, {
      scope: 'all',
      occurrenceDate: '2026-01-05',
      date: '2026-01-06',
      startTime: '10:00',
      endTime: '11:00',
    })
    expect(rows.get(block.id)).toMatchObject({
      date: '2026-01-02',
      weekDays: [2, 4],
      repeatUntil: '2026-02-01',
      skipDates: ['2026-01-08'],
      startTime: '10:00',
    })
  })

  it('moving all of a work-days series keeps its days; an every-2-weeks one only within a week', async () => {
    const workDays = await setup({ repeat: 'WEEKLY', weekDays: [1, 2, 3, 4, 5] })
    await workDays.service.update(workDays.block.id, {
      scope: 'all',
      occurrenceDate: '2026-01-05',
      date: '2026-01-06',
    })
    expect(workDays.rows.get(workDays.block.id)).toMatchObject({
      date: '2026-01-02',
      weekDays: [1, 2, 3, 4, 5],
    })

    // Thu 1 Jan + Sat every 2 weeks: Sat 3 → Mon 5 would put it in the next week.
    const biweekly = await setup({ repeat: 'WEEKLY', interval: 2, weekDays: [4, 6] })
    const across = biweekly.service.update(biweekly.block.id, {
      scope: 'all',
      occurrenceDate: '2026-01-03',
      date: '2026-01-05',
    })
    expect(await code(across)).toBe(400)
  })

  it('refuses choosing an inactive doctor on an edit', async () => {
    const { service, block } = await setup()
    expect(await code(service.update(block.id, { scope: 'all', doctorId: 'd2' }))).toBe(400)
  })

  it('moving one of this and following splits the series where it moves', async () => {
    const { service, block, days, rows } = await setup()
    const next = await service.update(block.id, {
      scope: 'following',
      occurrenceDate: '2026-01-04',
      date: '2026-01-05',
    })
    expect(rows.get(block.id)!.repeatUntil).toBe('2026-01-03')
    expect(next).toMatchObject({ date: '2026-01-05', repeat: 'DAILY' })
    expect(await days('2026-01-02', '2026-01-07')).toEqual([
      '2026-01-02 13:00',
      '2026-01-03 13:00',
      '2026-01-05 13:00',
      '2026-01-06 13:00',
    ])
  })

  it('refuses a day that is not an occurrence, and an empty edit', async () => {
    const { service, block } = await setup({ repeat: 'WEEKLY', weekDays: [1] })
    const notOn = service.update(block.id, {
      scope: 'this',
      occurrenceDate: '2026-01-02',
      title: 'x',
    })
    expect(await code(notOn)).toBe(400)
    expect(await code(service.update(block.id, { scope: 'all' }))).toBe(400)
    expect(await code(service.update('missing', { scope: 'all', title: 'x' }))).toBe(404)
  })

  it('delete only this one / this and following / all', async () => {
    const { service, block, days, rows } = await setup()
    await service.remove(block.id, { scope: 'this', date: '2026-01-02' })
    expect(await days('2026-01-01', '2026-01-04')).toEqual(['2026-01-01 13:00', '2026-01-03 13:00'])
    await service.remove(block.id, { scope: 'following', date: '2026-01-03' })
    expect(rows.get(block.id)!.repeatUntil).toBe('2026-01-02')
    expect(await days('2026-01-01', '2026-01-10')).toEqual(['2026-01-01 13:00'])
    // The last day left is taken out: nothing remains, so the series goes.
    await service.remove(block.id, { scope: 'this', date: '2026-01-01' })
    expect(rows.size).toBe(0)
    expect(await code(service.remove(block.id, { scope: 'all' }))).toBe(404)
  })

  it('a once-only block is always edited and deleted whole', async () => {
    const { service, block, rows } = await setup({ repeat: 'NONE' })
    await service.update(block.id, { scope: 'this', occurrenceDate: '2026-01-01', title: 'A' })
    expect(rows.size).toBe(1)
    expect(rows.get(block.id)!.title).toBe('A')
    await service.remove(block.id, { scope: 'this', date: '2026-01-01' })
    expect(rows.size).toBe(0)
  })
})
