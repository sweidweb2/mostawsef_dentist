import { describe, expect, it } from 'vitest'

import { decideAutoBackup } from '../../src/modules/backups/backups.policy.js'

const NOW = new Date('2026-12-24T18:00:00.000Z')
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 60 * 60 * 1000)

describe('when an automatic backup runs', () => {
  it.each([
    // trigger, last backup, changes since → decision
    ['ON_START', null, 0, true, 'first-backup'],
    ['ON_CLOSE', hoursAgo(1), 3, true, 'data-changed'],
    ['ON_CLOSE', hoursAgo(1), 0, false, 'no-changes'],
    ['ON_START', hoursAgo(14), 5, true, 'data-changed'],
    ['ON_START', hoursAgo(14), 0, false, 'no-changes'],
    ['DAILY', hoursAgo(23), 9, false, 'too-recent'],
    ['DAILY', hoursAgo(24), 9, true, 'data-changed'],
    ['DAILY', hoursAgo(30), 0, false, 'no-changes'],
    ['DAILY', hoursAgo(24 * 7), 0, true, 'week-old'],
    ['ON_CLOSE', hoursAgo(24 * 8), 0, true, 'week-old'],
  ] as const)('%s, last %s, %d changes → run=%s (%s)', (trigger, last, changes, run, reason) => {
    expect(
      decideAutoBackup({ trigger, lastSuccessAt: last, changesSince: changes, now: NOW }),
    ).toEqual({ run, reason })
  })
})
