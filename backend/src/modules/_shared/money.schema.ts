import { z } from 'zod'

import { MAX_MONEY } from '../../../../shared/src/money.js'

const hasAtMostTwoDecimals = (v: number) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6

/**
 * A USD amount for a `Decimal(12, 2)` column: a finite number, 0 or more, two decimals at most.
 * `label` names it in the error messages (`Price must be a number`).
 */
export const moneyField = (label: string) =>
  z
    .number({ message: `${label} must be a number` })
    .finite()
    .min(0, { message: `${label} cannot be negative` })
    .max(MAX_MONEY, { message: `${label} is too large` })
    .refine(hasAtMostTwoDecimals, { message: `${label} can have at most 2 decimals` })

export const moneySchema = moneyField('Amount')

/** Same, but strictly more than 0 (payments). */
export const positiveMoneySchema = moneySchema.refine((v) => v > 0, {
  message: 'Amount must be more than 0',
})
