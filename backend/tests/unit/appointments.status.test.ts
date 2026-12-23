import { describe, expect, it } from 'vitest'

import {
  allowedStatuses,
  hasStarted,
  isPastSlot,
  localClock,
  resolveStatus,
  statusForSlot,
} from '../../src/modules/appointments/appointments.status.js'

// Local wall clock: 2026-12-22 10:00 (constructed in local time on purpose).
const NOW = new Date(2026, 11, 22, 10, 0)

const slot = (date: string, startTime: string, endTime: string) => ({ date, startTime, endTime })
const PAST = slot('2026-12-21', '09:00', '09:30')
const FUTURE = slot('2026-12-23', '09:00', '09:30')
const IN_PROGRESS = slot('2026-12-22', '09:45', '10:15')

describe('appointment status rules', () => {
  it('reads the local clock', () => {
    expect(localClock(NOW)).toEqual({ date: '2026-12-22', time: '10:00' })
  })

  it('is past once the end time is reached', () => {
    expect(isPastSlot(PAST, NOW)).toBe(true)
    expect(isPastSlot(FUTURE, NOW)).toBe(false)
    expect(isPastSlot(slot('2026-12-22', '09:30', '10:00'), NOW)).toBe(true)
    // In progress (started, not ended) still counts as upcoming.
    expect(isPastSlot(slot('2026-12-22', '09:45', '10:15'), NOW)).toBe(false)
  })

  it('future → PENDING, whatever it was', () => {
    for (const previous of ['PENDING', 'COMPLETED', 'CANCELLED', 'MISSED', null] as const) {
      expect(statusForSlot(FUTURE, previous, NOW)).toBe('PENDING')
    }
  })

  it('past → COMPLETED, but MISSED / CANCELLED stay as they are', () => {
    expect(statusForSlot(PAST, null, NOW)).toBe('COMPLETED')
    expect(statusForSlot(PAST, 'PENDING', NOW)).toBe('COMPLETED')
    expect(statusForSlot(PAST, 'COMPLETED', NOW)).toBe('COMPLETED')
    expect(statusForSlot(PAST, 'MISSED', NOW)).toBe('MISSED')
    expect(statusForSlot(PAST, 'CANCELLED', NOW)).toBe('CANCELLED')
  })

  it('offers only the statuses that fit the time', () => {
    expect(allowedStatuses(FUTURE, NOW)).toEqual(['PENDING', 'CANCELLED'])
    expect(allowedStatuses(PAST, NOW)).toEqual(['COMPLETED', 'MISSED', 'CANCELLED'])
    // Under way: finished early or never came can be recorded at once.
    expect(allowedStatuses(IN_PROGRESS, NOW)).toEqual([
      'PENDING',
      'COMPLETED',
      'CANCELLED',
      'MISSED',
    ])
  })

  it('has started once the start time is reached', () => {
    expect(hasStarted(IN_PROGRESS, NOW)).toBe(true)
    expect(hasStarted(slot('2026-12-22', '10:00', '10:30'), NOW)).toBe(true)
    expect(hasStarted(slot('2026-12-22', '10:01', '10:30'), NOW)).toBe(false)
    expect(hasStarted(FUTURE, NOW)).toBe(false)
    expect(hasStarted(PAST, NOW)).toBe(true)
  })

  it('a slot under way stays pending, keeping an outcome already recorded', () => {
    expect(statusForSlot(IN_PROGRESS, null, NOW)).toBe('PENDING')
    expect(statusForSlot(IN_PROGRESS, 'CANCELLED', NOW)).toBe('PENDING')
    expect(statusForSlot(IN_PROGRESS, 'COMPLETED', NOW)).toBe('COMPLETED')
    expect(statusForSlot(IN_PROGRESS, 'MISSED', NOW)).toBe('MISSED')
    expect(
      resolveStatus({
        slot: IN_PROGRESS,
        previous: 'PENDING',
        requested: 'COMPLETED',
        slotChanged: false,
        now: NOW,
      }),
    ).toBe('COMPLETED')
  })

  it('an explicit status wins when it fits, else is rejected (null)', () => {
    const base = { previous: 'PENDING' as const, slotChanged: false, now: NOW }
    expect(resolveStatus({ ...base, slot: FUTURE, requested: 'CANCELLED' })).toBe('CANCELLED')
    expect(resolveStatus({ ...base, slot: PAST, requested: 'MISSED' })).toBe('MISSED')
    expect(resolveStatus({ ...base, slot: FUTURE, requested: 'COMPLETED' })).toBeNull()
    expect(resolveStatus({ ...base, slot: PAST, requested: 'PENDING' })).toBeNull()
  })

  it('a moved slot is recalculated; an untouched one keeps its status', () => {
    expect(resolveStatus({ slot: FUTURE, previous: 'MISSED', slotChanged: true, now: NOW })).toBe(
      'PENDING',
    )
    expect(resolveStatus({ slot: PAST, previous: 'CANCELLED', slotChanged: true, now: NOW })).toBe(
      'CANCELLED',
    )
    expect(
      resolveStatus({ slot: FUTURE, previous: 'CANCELLED', slotChanged: false, now: NOW }),
    ).toBe('CANCELLED')
    // Untouched but its time has passed: pending settles to completed.
    expect(resolveStatus({ slot: PAST, previous: 'PENDING', slotChanged: false, now: NOW })).toBe(
      'COMPLETED',
    )
  })
})
