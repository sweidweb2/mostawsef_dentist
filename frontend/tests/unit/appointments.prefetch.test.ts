/**
 * The route loader prefetches the calendar's first week; the hook takes it once, only for the
 * same range and while it is fresh.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  currentWeekRange,
  prefetchCurrentWeek,
  takePrefetched,
} from '@/features/clinic/appointments/prefetch'
import * as api from '@/services/appointments'

vi.mock('@/services/appointments', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/appointments')>()),
  listAppointments: vi.fn(),
}))

// Tuesday 22 December 2026.
const NOW = new Date(2026, 11, 22, 10, 0)

describe('appointments prefetch', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    vi.mocked(api.listAppointments).mockResolvedValue([])
  })
  afterEach(() => {
    takePrefetched({ from: '', to: '' })
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('computes the week FullCalendar opens on (Sunday in English, Saturday in Arabic)', () => {
    expect(currentWeekRange('en')).toEqual({ from: '2026-12-20', to: '2026-12-27' })
    expect(currentWeekRange('ar')).toEqual({ from: '2026-12-19', to: '2026-12-26' })
  })

  it('hands the prefetched load to the matching range once', async () => {
    prefetchCurrentWeek()
    expect(api.listAppointments).toHaveBeenCalledWith({ from: '2026-12-20', to: '2026-12-27' })

    const range = { from: '2026-12-20', to: '2026-12-27' }
    await expect(takePrefetched(range)).resolves.toEqual([])
    expect(takePrefetched(range)).toBeNull()
  })

  it('ignores a prefetch for another range or one that went stale', () => {
    prefetchCurrentWeek()
    expect(takePrefetched({ from: '2026-12-01', to: '2027-01-01' })).toBeNull()

    prefetchCurrentWeek()
    vi.setSystemTime(new Date(NOW.getTime() + 60_000))
    expect(takePrefetched({ from: '2026-12-20', to: '2026-12-27' })).toBeNull()
  })
})
