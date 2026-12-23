/** Mirror of the backend status rules — the same cases as backend/tests/unit/appointments.status.test.ts. */
import { describe, expect, it } from 'vitest'

import { nextHalfHourSlot } from '@/features/clinic/appointments/slots'
import {
  allowedStatuses,
  isPastSlot,
  resolveStatus,
  statusForSlot,
  toDateKey,
  toTimeKey,
} from '@/features/clinic/appointments/status'

const NOW = new Date(2026, 11, 22, 10, 0) // local 2026-12-22 10:00
const PAST = { date: '2026-12-21', startTime: '09:00', endTime: '09:30' }
const FUTURE = { date: '2026-12-23', startTime: '09:00', endTime: '09:30' }
const IN_PROGRESS = { date: '2026-12-22', startTime: '09:45', endTime: '10:15' }

describe('appointment status rules (frontend mirror)', () => {
  it('formats local date / time keys', () => {
    expect(toDateKey(NOW)).toBe('2026-12-22')
    expect(toTimeKey(NOW)).toBe('10:00')
  })

  it('is past once the end time is reached', () => {
    expect(isPastSlot(PAST, NOW)).toBe(true)
    expect(isPastSlot(FUTURE, NOW)).toBe(false)
    expect(isPastSlot({ date: '2026-12-22', startTime: '09:30', endTime: '10:00' }, NOW)).toBe(true)
    expect(isPastSlot({ date: '2026-12-22', startTime: '09:45', endTime: '10:15' }, NOW)).toBe(
      false,
    )
  })

  it('future → PENDING; past → COMPLETED unless MISSED / CANCELLED', () => {
    expect(statusForSlot(FUTURE, 'CANCELLED', NOW)).toBe('PENDING')
    expect(statusForSlot(FUTURE, 'MISSED', NOW)).toBe('PENDING')
    expect(statusForSlot(PAST, 'PENDING', NOW)).toBe('COMPLETED')
    expect(statusForSlot(PAST, 'MISSED', NOW)).toBe('MISSED')
    expect(statusForSlot(PAST, 'CANCELLED', NOW)).toBe('CANCELLED')
  })

  it('offers only the statuses that fit the time', () => {
    expect(allowedStatuses(FUTURE, NOW)).toEqual(['PENDING', 'CANCELLED'])
    expect(allowedStatuses(PAST, NOW)).toEqual(['COMPLETED', 'MISSED', 'CANCELLED'])
    // Under way: any status (finished early, or never came).
    expect(allowedStatuses(IN_PROGRESS, NOW)).toEqual([
      'PENDING',
      'COMPLETED',
      'CANCELLED',
      'MISSED',
    ])
  })

  it('a slot under way stays pending unless its outcome was already recorded', () => {
    expect(statusForSlot(IN_PROGRESS, null, NOW)).toBe('PENDING')
    expect(statusForSlot(IN_PROGRESS, 'COMPLETED', NOW)).toBe('COMPLETED')
    expect(statusForSlot(IN_PROGRESS, 'MISSED', NOW)).toBe('MISSED')
  })

  it('resolves explicit, moved and untouched cases like the server', () => {
    expect(
      resolveStatus({
        slot: FUTURE,
        previous: 'PENDING',
        requested: 'COMPLETED',
        slotChanged: false,
        now: NOW,
      }),
    ).toBeNull()
    expect(resolveStatus({ slot: PAST, previous: 'CANCELLED', slotChanged: true, now: NOW })).toBe(
      'CANCELLED',
    )
    expect(
      resolveStatus({ slot: FUTURE, previous: 'CANCELLED', slotChanged: false, now: NOW }),
    ).toBe('CANCELLED')
  })
})

describe('next half-hour slot (New appointment button)', () => {
  const at = (h: number, m: number) => new Date(2026, 11, 22, h, m)

  it('rounds up to the next half hour today', () => {
    expect(nextHalfHourSlot(at(10, 5))).toEqual({
      date: '2026-12-22',
      startTime: '10:30',
      endTime: '11:00',
    })
    expect(nextHalfHourSlot(at(10, 30))).toEqual({
      date: '2026-12-22',
      startTime: '11:00',
      endTime: '11:30',
    })
    expect(nextHalfHourSlot(at(22, 45))).toEqual({
      date: '2026-12-22',
      startTime: '23:00',
      endTime: '23:30',
    })
  })

  it('late in the evening proposes tomorrow morning, never a past or midnight slot', () => {
    const tomorrow = { date: '2026-12-23', startTime: '09:00', endTime: '09:30' }
    expect(nextHalfHourSlot(at(23, 10))).toEqual(tomorrow)
    expect(nextHalfHourSlot(at(23, 45))).toEqual(tomorrow)
    // Across a month / year end.
    expect(nextHalfHourSlot(new Date(2026, 11, 31, 23, 40))).toEqual({
      ...tomorrow,
      date: '2027-01-01',
    })
  })
})
