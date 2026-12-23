import { describe, expect, it } from 'vitest'

import { periodRange } from '../../../shared/src/accounting.js'

describe('accounting periodRange', () => {
  it('a day is [day, next day); a month is [1st, next 1st)', () => {
    expect(periodRange('2026-12-23')).toEqual({ from: '2026-12-23', to: '2026-12-24' })
    expect(periodRange('2026-12-31')).toEqual({ from: '2026-12-31', to: '2027-01-01' })
    expect(periodRange('2024-02-28')).toEqual({ from: '2024-02-28', to: '2024-02-29' })
    expect(periodRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-03-01' })
    expect(periodRange('2026-12')).toEqual({ from: '2026-12-01', to: '2027-01-01' })
  })

  it('rejects anything that is not a real day or month', () => {
    for (const bad of ['2026-02-29', '2026-13', '2026-00', '2026-1-1', '2026', '', 'x']) {
      expect(periodRange(bad)).toBeNull()
    }
  })
})
