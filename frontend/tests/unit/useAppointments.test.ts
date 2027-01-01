/**
 * Optimistic mutations: the screen changes before the server answers, the server's copy wins on
 * success, and only the failed appointment rolls back on error.
 */
import { createElement, type ReactNode } from 'react'
import { notifyManager, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  APPOINTMENTS_REFRESH_MS,
  RANGE_FRESH_MS,
  useAppointments,
} from '@/features/clinic/appointments/useAppointments'
import { queryClient } from '@/lib/query'
import { ApiError } from '@/services/api'
import type { Appointment } from '@/services/appointments'
import * as api from '@/services/appointments'
import { toastApiError } from '@/services/toast'
import { useAuthStore } from '@/stores/authStore'

vi.mock('@/services/appointments', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/appointments')>()),
  listAppointments: vi.fn(),
  createAppointment: vi.fn(),
  updateAppointment: vi.fn(),
  deleteAppointment: vi.fn(),
}))
vi.mock('@/services/toast', () => ({ toastApiError: vi.fn() }))

const NOW = new Date(2026, 11, 22, 10, 0)

// Query results reach the hook in a microtask, not a timer (these tests fake the clock).
notifyManager.setScheduler(queueMicrotask)

/** The app's query cache: the hook keeps its ranges there. */
const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client: queryClient }, children)
const RANGE = { from: '2026-12-20', to: '2026-12-27' }

function appt(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: 'a1',
    date: '2026-12-23',
    startTime: '09:00',
    endTime: '09:30',
    status: 'PENDING',
    notes: null,
    patientId: 'p1',
    doctorId: 'd1',
    patient: { id: 'p1', fullName: 'Maya Nassar', fileNumber: 'F-2' },
    doctor: { id: 'd1', name: 'Dr. Rami' },
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function renderLoaded(rows: Appointment[]) {
  vi.mocked(api.listAppointments).mockResolvedValue(rows)
  const hook = renderHook(() => useAppointments('d1'), { wrapper })
  act(() => hook.result.current.showRange(RANGE))
  await waitFor(() => expect(hook.result.current.status).toBe('ready'))
  return hook
}

const find = (hook: Awaited<ReturnType<typeof renderLoaded>>, id: string) =>
  hook.result.current.items.find((a) => a.id === id)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  queryClient.clear()
})

describe('useAppointments — optimistic mutations', () => {
  it('moves at once with the recalculated status, then takes the server copy', async () => {
    const hook = await renderLoaded([appt({ status: 'MISSED', date: '2026-12-21' })])
    const server = deferred<Appointment>()
    vi.mocked(api.updateAppointment).mockReturnValue(server.promise)

    let done!: Promise<void>
    act(() => {
      done = hook.result.current.update('a1', { date: '2026-12-24' })
    })

    // Before the server answers: moved to the future → pending, marked optimistic.
    expect(find(hook, 'a1')).toMatchObject({
      date: '2026-12-24',
      status: 'PENDING',
      optimistic: true,
    })
    expect(api.updateAppointment).toHaveBeenCalledWith('a1', { date: '2026-12-24' })

    await act(async () => {
      server.resolve(appt({ date: '2026-12-24', status: 'PENDING', notes: 'from server' }))
      await done
    })
    expect(find(hook, 'a1')).toMatchObject({ notes: 'from server' })
    expect(find(hook, 'a1')?.optimistic).toBeUndefined()
  })

  it('rolls only the failed appointment back', async () => {
    const hook = await renderLoaded([
      appt(),
      appt({ id: 'a2', startTime: '11:00', endTime: '11:30' }),
    ])
    vi.mocked(api.updateAppointment).mockRejectedValue(new ApiError(500, 'boom'))

    await act(async () => {
      await hook.result.current.update('a1', { date: '2026-12-21' })
    })

    expect(find(hook, 'a1')).toMatchObject({ date: '2026-12-23', status: 'PENDING' })
    expect(find(hook, 'a2')).toMatchObject({ startTime: '11:00' })
  })

  it('a slow older response never overwrites a newer change', async () => {
    const hook = await renderLoaded([appt()])
    const first = deferred<Appointment>()
    const second = deferred<Appointment>()
    vi.mocked(api.updateAppointment)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)

    let p1!: Promise<void>
    let p2!: Promise<void>
    act(() => {
      p1 = hook.result.current.update('a1', { startTime: '10:00', endTime: '10:30' })
    })
    act(() => {
      p2 = hook.result.current.update('a1', { startTime: '12:00', endTime: '12:30' })
    })

    await act(async () => {
      second.resolve(appt({ startTime: '12:00', endTime: '12:30' }))
      await p2
      first.resolve(appt({ startTime: '10:00', endTime: '10:30' }))
      await p1
    })

    expect(find(hook, 'a1')).toMatchObject({ startTime: '12:00', endTime: '12:30' })
  })

  it('creates with a temporary id, then swaps in the saved appointment', async () => {
    const hook = await renderLoaded([])
    const server = deferred<Appointment>()
    vi.mocked(api.createAppointment).mockReturnValue(server.promise)

    let done!: Promise<void>
    act(() => {
      done = hook.result.current.create(
        {
          date: '2026-12-21',
          startTime: '09:00',
          endTime: '09:30',
          patientId: 'p1',
          doctorId: 'd1',
        },
        { patient: appt().patient, doctor: appt().doctor },
      )
    })

    const temp = hook.result.current.items[0]
    expect(temp.id).toMatch(/^tmp-/)
    expect(temp).toMatchObject({ status: 'COMPLETED', optimistic: true }) // created in the past

    await act(async () => {
      server.resolve(appt({ id: 'real-1', date: '2026-12-21', status: 'COMPLETED' }))
      await done
    })
    expect(hook.result.current.items.map((a) => a.id)).toEqual(['real-1'])
  })

  it('a failed create disappears again', async () => {
    const hook = await renderLoaded([])
    vi.mocked(api.createAppointment).mockRejectedValue(new ApiError(400, 'Patient not found'))

    await act(async () => {
      await hook.result.current.create(
        {
          date: '2026-12-23',
          startTime: '09:00',
          endTime: '09:30',
          patientId: 'x',
          doctorId: 'd1',
        },
        { patient: appt().patient, doctor: appt().doctor },
      )
    })
    expect(hook.result.current.items).toEqual([])
  })

  it('deletes at once and restores the appointment if the server refuses', async () => {
    const hook = await renderLoaded([appt()])
    const server = deferred<void>()
    vi.mocked(api.deleteAppointment).mockReturnValue(server.promise)

    let done!: Promise<void>
    act(() => {
      done = hook.result.current.remove('a1')
    })
    expect(find(hook, 'a1')).toBeUndefined()

    await act(async () => {
      server.reject(new ApiError(500, 'boom'))
      await done
    })
    expect(find(hook, 'a1')).toMatchObject({ id: 'a1', status: 'PENDING' })
  })

  it('a delete of something already gone stays deleted', async () => {
    const hook = await renderLoaded([appt()])
    vi.mocked(api.deleteAppointment).mockRejectedValue(new ApiError(404, 'Appointment not found'))

    await act(async () => {
      await hook.result.current.remove('a1')
    })
    expect(find(hook, 'a1')).toBeUndefined()
  })
})

describe('useAppointments — background refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(NOW)
  })

  async function tick(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  }

  async function renderOpen(rows: Appointment[]) {
    vi.mocked(api.listAppointments).mockResolvedValue(rows)
    const hook = renderHook(() => useAppointments('d1'), { wrapper })
    act(() => hook.result.current.showRange(RANGE))
    await tick(0)
    expect(hook.result.current.status).toBe('ready')
    return hook
  }

  it('reloads the range every 30 minutes and picks up swept statuses', async () => {
    const hook = await renderOpen([appt()])
    expect(api.listAppointments).toHaveBeenCalledTimes(1)

    vi.mocked(api.listAppointments).mockResolvedValue([appt({ status: 'COMPLETED' })])
    await tick(APPOINTMENTS_REFRESH_MS)
    expect(api.listAppointments).toHaveBeenCalledTimes(2)
    expect(api.listAppointments).toHaveBeenLastCalledWith(
      { ...RANGE, doctorId: 'd1' },
      expect.anything(),
    )
    expect(find(hook, 'a1')?.status).toBe('COMPLETED')
    expect(hook.result.current.status).toBe('ready')
  })

  it('a failed background refresh keeps the data and shows no error', async () => {
    const hook = await renderOpen([appt()])
    vi.mocked(api.listAppointments).mockRejectedValue(new ApiError(500, 'boom'))

    await tick(APPOINTMENTS_REFRESH_MS)
    expect(hook.result.current.status).toBe('ready')
    expect(find(hook, 'a1')).toMatchObject({ id: 'a1', status: 'PENDING' })
    expect(toastApiError).not.toHaveBeenCalled()
  })

  it('stops refreshing once the calendar unmounts', async () => {
    const hook = await renderOpen([appt()])
    hook.unmount()
    await tick(APPOINTMENTS_REFRESH_MS * 2)
    expect(api.listAppointments).toHaveBeenCalledTimes(1)
  })
})

describe('useAppointments — range cache', () => {
  it('a range seen seconds ago shows at once on the next visit, without a request', async () => {
    const first = await renderLoaded([appt()])
    first.unmount()
    expect(api.listAppointments).toHaveBeenCalledTimes(1)

    const again = renderHook(() => useAppointments('d1'), { wrapper })
    act(() => again.result.current.showRange(RANGE))
    expect(again.result.current.status).toBe('ready')
    expect(find(again, 'a1')).toMatchObject({ id: 'a1' })
    expect(api.listAppointments).toHaveBeenCalledTimes(1)
  })

  it('an older cached range shows at once, then reloads in the background', async () => {
    const first = await renderLoaded([appt()])
    first.unmount()
    vi.setSystemTime(NOW.getTime() + RANGE_FRESH_MS + 1)
    const server = deferred<Appointment[]>()
    vi.mocked(api.listAppointments).mockReturnValue(server.promise)

    const again = renderHook(() => useAppointments('d1'), { wrapper })
    act(() => again.result.current.showRange(RANGE))
    // Cached copy on screen, no loading state, while the reload runs.
    expect(again.result.current.status).toBe('ready')
    expect(find(again, 'a1')?.status).toBe('PENDING')
    expect(api.listAppointments).toHaveBeenCalledTimes(2)

    await act(async () => server.resolve([appt({ status: 'COMPLETED' })]))
    expect(find(again, 'a1')?.status).toBe('COMPLETED')
  })

  it('a change from the calendar clears the cache, so the next visit reloads', async () => {
    const first = await renderLoaded([appt()])
    vi.mocked(api.updateAppointment).mockResolvedValue(appt({ notes: 'saved' }))
    await act(async () => {
      await first.result.current.update('a1', { notes: 'saved' })
    })
    first.unmount()

    await renderLoaded([appt({ notes: 'saved' })])
    expect(api.listAppointments).toHaveBeenCalledTimes(2)
  })
  it('a failed background reload keeps the cached range on screen and says so', async () => {
    const first = await renderLoaded([appt()])
    first.unmount()
    vi.setSystemTime(NOW.getTime() + RANGE_FRESH_MS + 1)
    vi.mocked(api.listAppointments).mockRejectedValue(new ApiError(500, 'boom'))

    const again = renderHook(() => useAppointments('d1'), { wrapper })
    act(() => again.result.current.showRange(RANGE))
    await waitFor(() => expect(toastApiError).toHaveBeenCalledTimes(1))
    expect(again.result.current.status).toBe('ready')
    expect(find(again, 'a1')).toMatchObject({ id: 'a1' })
  })

  it('signing out clears the cache, so the next user reloads', async () => {
    const first = await renderLoaded([appt()])
    first.unmount()
    act(() => {
      useAuthStore.setState({ user: { id: 'u1' } as never })
      useAuthStore.setState({ user: null })
    })

    await renderLoaded([appt()])
    expect(api.listAppointments).toHaveBeenCalledTimes(2)
  })
})
