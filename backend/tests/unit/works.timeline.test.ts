import { describe, expect, it } from 'vitest'

import type { TimelineSource, WorksRepository } from '../../src/modules/works/works.repository.js'
import { buildTimeline, createWorksService } from '../../src/modules/works/works.service.js'
import type { Payment, WorkTimelineAppointment } from '../../src/modules/works/works.types.js'

const payment = (id: string, paidAt: string, amount: number, type: Payment['type'] = 'PAYMENT') =>
  ({
    id,
    workId: 'w1',
    type,
    amount,
    paidAt,
    notes: null,
    createdAt: 'x',
    updatedAt: 'x',
  }) satisfies Payment

const visit = (id: string, date: string, startTime: string): WorkTimelineAppointment => ({
  id,
  date,
  startTime,
  endTime: '23:59',
  status: 'COMPLETED',
  notes: null,
  doctor: { id: 'd1', name: 'Dr. Sami' },
})

// Local noon: the same clinic day whatever the test machine's time zone.
const OPENED = new Date(2026, 11, 20, 12, 0)

/** Opened on its creation day, with one item done that day. */
const EMPTY = {
  createdAt: OPENED,
  openedOn: null,
  items: [
    {
      workCategory: { id: 'c1', name: 'Filling' },
      addedOn: '2026-12-20',
      teeth: [{ toothCode: '16', addedOn: '2026-12-20' }],
    },
  ],
}

describe('buildTimeline', () => {
  it('groups by day, oldest first, with the net paid by the end of each day', () => {
    const source: TimelineSource = {
      ...EMPTY,
      payments: [
        payment('p1', '2026-12-20', 40),
        payment('p2', '2026-12-22', 80),
        payment('r1', '2026-12-22', 20, 'REFUND'),
      ],
      appointments: [visit('a2', '2026-12-28', '09:00'), visit('a1', '2026-12-20', '10:00')],
    }
    const { workId, days } = buildTimeline('w1', source)
    expect(workId).toBe('w1')
    expect(days.map((d) => [d.date, d.events.map((e) => e.kind), d.paidToDate])).toEqual([
      ['2026-12-20', ['opened', 'visit', 'payment'], 40],
      ['2026-12-22', ['payment', 'payment'], 100],
      // A later appointment (e.g. upcoming) closes the timeline, money unchanged.
      ['2026-12-28', ['visit'], 100],
    ])
    // The opening day lists what was done that day.
    expect(days[0]!.events[0]).toEqual({
      kind: 'opened',
      at: OPENED.toISOString(),
      items: [{ workCategory: { id: 'c1', name: 'Filling' }, teeth: ['16'], isNew: true }],
    })
  })

  it('orders a day: opened, appointments by start time, payments as recorded', () => {
    const { days } = buildTimeline('w1', {
      ...EMPTY,
      payments: [payment('p2', '2026-12-20', 5), payment('p1', '2026-12-20', 5)],
      appointments: [visit('late', '2026-12-20', '15:00'), visit('early', '2026-12-20', '08:30')],
    })
    expect(
      days[0]!.events.map((e) =>
        e.kind === 'visit' ? e.appointment.id : e.kind === 'payment' ? e.payment.id : e.kind,
      ),
    ).toEqual(['opened', 'early', 'late', 'p2', 'p1'])
  })

  it('a work with nothing else has only its opening day', () => {
    const { days } = buildTimeline('w1', { ...EMPTY, payments: [], appointments: [] })
    expect(days).toEqual([
      {
        date: '2026-12-20',
        events: [
          {
            kind: 'opened',
            at: OPENED.toISOString(),
            items: [{ workCategory: { id: 'c1', name: 'Filling' }, teeth: ['16'], isNew: true }],
          },
        ],
        paidToDate: 0,
      },
    ])
  })

  it('shows items and teeth done after the opening day on their own days', () => {
    const { days } = buildTimeline('w1', {
      ...EMPTY,
      items: [
        {
          workCategory: { id: 'c1', name: 'Filling' },
          addedOn: '2026-12-20',
          // 16 came with the item; 17 was added to it later.
          teeth: [
            { toothCode: '16', addedOn: '2026-12-20' },
            { toothCode: '17', addedOn: '2026-12-24' },
          ],
        },
        {
          workCategory: { id: 'c2', name: 'Crown' },
          addedOn: '2026-12-24',
          teeth: [{ toothCode: '26', addedOn: '2026-12-24' }],
        },
        { workCategory: { id: 'c3', name: 'Cleaning' }, addedOn: '2026-12-26', teeth: [] },
      ],
      payments: [payment('p1', '2026-12-24', 10)],
      appointments: [visit('a2', '2026-12-24', '09:00')],
    })
    expect(days.map((d) => [d.date, d.events.map((e) => e.kind)])).toEqual([
      ['2026-12-20', ['opened']],
      ['2026-12-24', ['items-added', 'visit', 'payment']],
      ['2026-12-26', ['items-added']],
    ])
    expect(days[1]!.events[0]).toEqual({
      kind: 'items-added',
      items: [
        { workCategory: { id: 'c1', name: 'Filling' }, teeth: ['17'], isNew: false },
        { workCategory: { id: 'c2', name: 'Crown' }, teeth: ['26'], isNew: true },
      ],
    })
    expect(days[2]!.events[0]).toEqual({
      kind: 'items-added',
      items: [{ workCategory: { id: 'c3', name: 'Cleaning' }, teeth: [], isNew: true }],
    })
  })

  it('opens on the day of the appointment it was created in, not the day it was typed in', () => {
    // Entered on the 22nd for the appointment of the 20th.
    const { days } = buildTimeline('w1', {
      createdAt: new Date(2026, 11, 22, 9, 0),
      openedOn: '2026-12-20',
      items: [{ workCategory: { id: 'c1', name: 'Filling' }, addedOn: '2026-12-20', teeth: [] }],
      payments: [],
      appointments: [visit('a1', '2026-12-20', '10:00')],
    })
    expect(days.map((d) => [d.date, d.events.map((e) => e.kind)])).toEqual([
      ['2026-12-20', ['opened', 'visit']],
    ])
  })

  it('shows items done before the opening day (a work opened in a future appointment)', () => {
    // Created on the 20th in the appointment of the 30th; a crown was added today (the 22nd)
    // from the patient page: it must show on the 22nd, not vanish.
    const { days } = buildTimeline('w1', {
      createdAt: OPENED,
      openedOn: '2026-12-30',
      items: [
        { workCategory: { id: 'c1', name: 'Filling' }, addedOn: '2026-12-30', teeth: [] },
        { workCategory: { id: 'c2', name: 'Crown' }, addedOn: '2026-12-22', teeth: [] },
      ],
      payments: [],
      appointments: [visit('a1', '2026-12-30', '10:00')],
    })
    expect(days.map((d) => [d.date, d.events.map((e) => e.kind)])).toEqual([
      ['2026-12-22', ['items-added']],
      ['2026-12-30', ['opened', 'visit']],
    ])
    const opened = days[1]!.events[0]
    expect(opened).toMatchObject({
      kind: 'opened',
      items: [{ workCategory: { id: 'c1', name: 'Filling' }, isNew: true }],
    })
  })

  it('without its appointment, opens on the day its earliest item was done', () => {
    // The appointment it was created in was deleted (doctor deactivated): its items keep that day.
    const { days } = buildTimeline('w1', {
      createdAt: OPENED,
      openedOn: null,
      items: [{ workCategory: { id: 'c1', name: 'Filling' }, addedOn: '2026-12-30', teeth: [] }],
      payments: [],
      appointments: [],
    })
    expect(days.map((d) => [d.date, d.events.map((e) => e.kind)])).toEqual([
      ['2026-12-30', ['opened']],
    ])
  })

  it('sums money in cents (no float drift)', () => {
    const { days } = buildTimeline('w1', {
      ...EMPTY,
      payments: [payment('a', '2026-12-20', 0.1), payment('b', '2026-12-20', 0.2)],
      appointments: [],
    })
    expect(days[0]!.paidToDate).toBe(0.3)
  })
})

describe('works service: timeline', () => {
  const service = (findTimeline: WorksRepository['findTimeline']) =>
    createWorksService({ findTimeline } as unknown as WorksRepository)

  it('answers the built timeline', async () => {
    const result = await service(async () => ({
      ...EMPTY,
      payments: [],
      appointments: [],
    })).timeline('w1')
    expect(result.days).toHaveLength(1)
  })

  it('404 for an unknown work', async () => {
    await expect(service(async () => null).timeline('nope')).rejects.toMatchObject({
      status: 404,
      code: 'WORK_NOT_FOUND',
    })
  })
})
