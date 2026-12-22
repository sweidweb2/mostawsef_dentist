import { z } from 'zod'

/** Largest value a `Decimal(12, 2)` column holds. */
export const MAX_MONEY = 9_999_999_999.99

const hasAtMostTwoDecimals = (v: number) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6

/** A USD amount for a `Decimal(12, 2)` column: a finite number, 0 or more, two decimals at most. */
export const moneySchema = z
  .number({ message: 'Amount must be a number' })
  .finite()
  .min(0, { message: 'Amount cannot be negative' })
  .max(MAX_MONEY, { message: 'Amount is too large' })
  .refine(hasAtMostTwoDecimals, { message: 'Amount can have at most 2 decimals' })

/** Same, but strictly more than 0 (payments). */
export const positiveMoneySchema = moneySchema.refine((v) => v > 0, {
  message: 'Amount must be more than 0',
})
