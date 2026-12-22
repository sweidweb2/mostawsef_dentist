import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const reportError = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../src/modules/error-logs/index.js', () => ({ reportError }))

import {
  APPOINTMENT_SWEEP_FIRST_RUN_MS,
  APPOINTMENT_SWEEP_INTERVAL_MS,
  runAppointmentSweep,
  startAppointmentSweep,
} from '../../src/jobs/appointment-sweep.js'

describe('appointment sweep job', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    reportError.mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('runs shortly after start, then every 30 minutes, and stops cleanly', async () => {
    const complete = vi.fn(async () => 0)
    const stop = startAppointmentSweep(complete)

    expect(complete).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(APPOINTMENT_SWEEP_FIRST_RUN_MS)
    expect(complete).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(APPOINTMENT_SWEEP_INTERVAL_MS)
    expect(complete).toHaveBeenCalledTimes(2)
    expect(APPOINTMENT_SWEEP_INTERVAL_MS).toBe(30 * 60 * 1000)

    stop()
    await vi.advanceTimersByTimeAsync(APPOINTMENT_SWEEP_INTERVAL_MS * 3)
    expect(complete).toHaveBeenCalledTimes(2)
  })

  it('reports failures as a JOB error instead of throwing', async () => {
    const boom = new Error('db down')
    await expect(runAppointmentSweep(async () => Promise.reject(boom))).resolves.toBeUndefined()
    expect(reportError).toHaveBeenCalledWith(boom, {
      source: 'JOB',
      meta: { job: 'appointment-sweep' },
    })
  })
})
