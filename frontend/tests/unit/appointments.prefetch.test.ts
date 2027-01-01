/**
 * The route loader prefetches the first week into the range cache; the page's own load of that
 * range shares it instead of asking again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { currentWeekRange, prefetchCurrentWeek } from '@/features/clinic/appointments/prefetch'
import {
  clearAppointmentsCache,
  RANGE_FRESH_MS,
  rangeQuery,
} from '@/features/clinic/appointments/rangeCache'
import { queryClient } from '@/lib/query'
import * as api from '@/services/appointments'

vi.mock('@/services/appointments', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/appointments')>()),
  listAppointments: vi.fn(),
}))

// Tuesday 22 December 2026.
const NOW = new Date(2026, 11, 22, 10, 0)
const WEEK = { from: '2026-12-20', to: '2026-12-27' }

describe('appointments prefetch', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    vi.mocked(api.listAppointments).mockResolvedValue([])
  })
  afterEach(() => {
    queryClient.clear()
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('computes the week FullCalendar opens on (Sunday in English, Saturday in Arabic)', () => {
    expect(currentWeekRange('en')).toEqual({ from: '2026-12-20', to: '2026-12-27' })
    expect(currentWeekRange('ar')).toEqual({ from: '2026-12-19', to: '2026-12-26' })
  })

  it("the calendar shares the prefetched load of its doctor's week (one request)", async () => {
    prefetchCurrentWeek('d1')
    expect(api.listAppointments).toHaveBeenCalledWith(
      { ...WEEK, doctorId: 'd1' },
      expect.anything(),
    )

    await expect(queryClient.fetchQuery(rangeQuery(WEEK, 'd1'))).resolves.toEqual([])
    expect(api.listAppointments).toHaveBeenCalledTimes(1)
  })

  it("the doctors page loads every doctor's week; another doctor loads on its own", async () => {
    prefetchCurrentWeek()
    expect(api.listAppointments).toHaveBeenCalledWith(
      { ...WEEK, doctorId: undefined },
      expect.anything(),
    )
    await queryClient.fetchQuery(rangeQuery(WEEK, 'd2'))
    expect(api.listAppointments).toHaveBeenCalledTimes(2)
  })

  it('a week cached seconds ago is not prefetched again; an older one is', async () => {
    await queryClient.fetchQuery(rangeQuery(WEEK, 'd1'))
    prefetchCurrentWeek('d1')
    expect(api.listAppointments).toHaveBeenCalledTimes(1)

    vi.setSystemTime(new Date(NOW.getTime() + RANGE_FRESH_MS + 1))
    prefetchCurrentWeek('d1')
    expect(api.listAppointments).toHaveBeenCalledTimes(2)
  })

  it('a change marks the cached weeks stale: the next prefetch asks again', async () => {
    await queryClient.fetchQuery(rangeQuery(WEEK, 'd1'))
    clearAppointmentsCache()
    prefetchCurrentWeek('d1')
    expect(api.listAppointments).toHaveBeenCalledTimes(2)
  })
})
