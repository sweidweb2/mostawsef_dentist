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

describe('buildTimeline', () => {
  it('groups by day, oldest first, with the net paid by the end of each day', () => {
    const source: TimelineSource = {
      createdAt: OPENED,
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
    expect(days[0]!.events[0]).toEqual({ kind: 'opened', at: OPENED.toISOString() })
  })

  it('orders a day: opened, appointments by start time, payments as recorded', () => {
    const { days } = buildTimeline('w1', {
      createdAt: OPENED,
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
    const { days } = buildTimeline('w1', { createdAt: OPENED, payments: [], appointments: [] })
    expect(days).toEqual([
      { date: '2026-12-20', events: [{ kind: 'opened', at: OPENED.toISOString() }], paidToDate: 0 },
    ])
  })

  it('sums money in cents (no float drift)', () => {
    const { days } = buildTimeline('w1', {
      createdAt: OPENED,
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
      createdAt: OPENED,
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
