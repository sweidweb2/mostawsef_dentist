import { describe, expect, it } from 'vitest'

import { centerPercentOf, settlementShares } from '../../../shared/src/accounting.js'
import { paymentsKeyOf } from '../../src/modules/accounting/accounting.service.js'

describe('settlementShares', () => {
  it('takes the lab off the total and splits the rest doctor / center', () => {
    expect(settlementShares(1000, 200, 45)).toEqual({
      remaining: 800,
      doctorAmount: 360,
      centerAmount: 440,
    })
  })

  it('rounds the doctor to the cent and gives the center the rest, so they always add up', () => {
    // 333.33 × 45% = 149.9985 → 150.00; the center gets 183.33.
    expect(settlementShares(333.33, 0, 45)).toEqual({
      remaining: 333.33,
      doctorAmount: 150,
      centerAmount: 183.33,
    })
    for (const [total, lab, pct] of [
      [100.01, 0.01, 33.33],
      [0.03, 0, 50],
      [999_999.99, 123.45, 45.5],
    ] as const) {
      const s = settlementShares(total, lab, pct)
      expect(Math.round(s.doctorAmount * 100) + Math.round(s.centerAmount * 100)).toBe(
        Math.round(s.remaining * 100),
      )
    }
  })

  it('works with 0% and 100%, and a lab equal to the total', () => {
    expect(settlementShares(500, 0, 0)).toMatchObject({ doctorAmount: 0, centerAmount: 500 })
    expect(settlementShares(500, 0, 100)).toMatchObject({ doctorAmount: 500, centerAmount: 0 })
    expect(settlementShares(500, 500, 45)).toEqual({
      remaining: 0,
      doctorAmount: 0,
      centerAmount: 0,
    })
  })

  it('splits a negative day as the exact mirror of the positive one (no -0)', () => {
    // 0.01 at 50%: the half cent goes to the doctor either way, so the refund takes it back.
    for (const [total, pct] of [
      [0.01, 50],
      [0.03, 50],
      [333.33, 45],
      [101.01, 33.33],
      [0.01, 0],
    ] as const) {
      const paid = settlementShares(total, 0, pct)
      const refunded = settlementShares(-total, 0, pct)
      expect(refunded.doctorAmount + paid.doctorAmount).toBe(0)
      expect(refunded.centerAmount + paid.centerAmount).toBe(0)
    }
    const tiny = settlementShares(-0.01, 0, 50)
    expect(Object.is(tiny.doctorAmount, -0.01)).toBe(true)
    expect(Object.is(tiny.centerAmount, 0)).toBe(true)
    expect(Object.is(settlementShares(-0.01, 0, 0).doctorAmount, 0)).toBe(true)
  })

  it('the center percent is the rest of 100, kept to two decimals', () => {
    expect(centerPercentOf(45)).toBe(55)
    expect(centerPercentOf(45.5)).toBe(54.5)
    expect(centerPercentOf(33.33)).toBe(66.67)
  })
})

describe('paymentsKeyOf', () => {
  const a = { id: 'p1', type: 'PAYMENT', cents: 10_000 }
  const b = { id: 'p2', type: 'REFUND', cents: 500 }

  it('does not depend on order', () => {
    expect(paymentsKeyOf([a, b])).toBe(paymentsKeyOf([b, a]))
  })

  it('changes when a payment is added, removed or its amount changes', () => {
    const key = paymentsKeyOf([a, b])
    expect(paymentsKeyOf([a])).not.toBe(key)
    expect(paymentsKeyOf([a, b, { id: 'p3', type: 'PAYMENT', cents: 1 }])).not.toBe(key)
    expect(paymentsKeyOf([{ ...a, cents: 10_001 }, b])).not.toBe(key)
  })
})
