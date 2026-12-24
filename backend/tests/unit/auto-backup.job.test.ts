import { describe, expect, it, vi } from 'vitest'

import type { AppConfig } from '../../src/config/index.js'
import { runAutoBackupCheck, startAutoBackups } from '../../src/jobs/auto-backup.js'

vi.mock('../../src/modules/error-logs/index.js', () => ({ reportError: vi.fn(async () => {}) }))

describe('auto-backup job', () => {
  it('never throws: a failed check is reported as a JOB error', async () => {
    const { reportError } = await import('../../src/modules/error-logs/index.js')
    await expect(
      runAutoBackupCheck('DAILY', async () => {
        throw new Error('disk full')
      }),
    ).resolves.toBeUndefined()
    expect(reportError).toHaveBeenCalledWith(expect.any(Error), {
      source: 'JOB',
      meta: { job: 'auto-backup', trigger: 'DAILY' },
    })
  })

  it('checks ON_START once after launch, then DAILY every hour', async () => {
    vi.useFakeTimers()
    try {
      const run = vi.fn(async () => ({ status: 'SKIPPED', reason: 'no-changes' }))
      const stop = startAutoBackups({} as AppConfig, run)

      await vi.advanceTimersByTimeAsync(2 * 60 * 1000)
      expect(run.mock.calls).toEqual([['ON_START']])
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
      expect(run.mock.calls).toEqual([['ON_START'], ['DAILY']])

      stop()
      await vi.advanceTimersByTimeAsync(5 * 60 * 60 * 1000)
      expect(run).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})
