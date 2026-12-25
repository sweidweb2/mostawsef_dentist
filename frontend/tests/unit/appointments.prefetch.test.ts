/**
 * The route loader prefetches the calendar's first week into the range cache; the calendar's own
 * load of that range shares it instead of asking again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { currentWeekRange, prefetchCurrentWeek } from '@/features/clinic/appointments/prefetch'
import {
  cachedRange,
  clearAppointmentsCache,
  fetchRange,
  RANGE_FRESH_MS,
} from '@/features/clinic/appointments/rangeCache'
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
    clearAppointmentsCache()
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('computes the week FullCalendar opens on (Sunday in English, Saturday in Arabic)', () => {
    expect(currentWeekRange('en')).toEqual({ from: '2026-12-20', to: '2026-12-27' })
    expect(currentWeekRange('ar')).toEqual({ from: '2026-12-19', to: '2026-12-26' })
  })

  it('the calendar shares the prefetched load of its range (one request)', async () => {
    prefetchCurrentWeek()
    expect(api.listAppointments).toHaveBeenCalledWith(WEEK)

    await expect(fetchRange(WEEK)).resolves.toEqual([])
    expect(api.listAppointments).toHaveBeenCalledTimes(1)
    expect(cachedRange(WEEK)).toEqual({ data: [], isFresh: true })
  })

  it('another range loads on its own', async () => {
    prefetchCurrentWeek()
    await fetchRange({ from: '2026-12-01', to: '2027-01-01' })
    expect(api.listAppointments).toHaveBeenCalledTimes(2)
  })

  it('a week cached seconds ago is not prefetched again; an older one is', async () => {
    await fetchRange(WEEK)
    prefetchCurrentWeek()
    expect(api.listAppointments).toHaveBeenCalledTimes(1)

    vi.setSystemTime(new Date(NOW.getTime() + RANGE_FRESH_MS + 1))
    prefetchCurrentWeek()
    expect(api.listAppointments).toHaveBeenCalledTimes(2)
  })

  it('a change during a load: its answer is shown but not remembered, the next load asks again', async () => {
    let resolve!: (rows: []) => void
    vi.mocked(api.listAppointments).mockReturnValueOnce(new Promise((r) => (resolve = r)))
    const first = fetchRange(WEEK)
    clearAppointmentsCache()
    resolve([])
    await expect(first).resolves.toEqual([])
    expect(cachedRange(WEEK)).toBeNull()

    await fetchRange(WEEK)
    expect(api.listAppointments).toHaveBeenCalledTimes(2)
  })
})
