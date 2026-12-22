/** Mirror of the backend status rules — the same cases as backend/tests/unit/appointments.status.test.ts. */
import { describe, expect, it } from 'vitest'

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
