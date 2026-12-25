import { z } from 'zod'

import { idSchema, isoDateSchema } from '../_shared/fields.schema.js'
import { moneyField } from '../_shared/money.schema.js'
import { paginationQuerySchema } from '../_shared/pagination.schema.js'
import { ACCOUNTING_GROUPS, periodRange } from './accounting.types.js'

/** `?year=2026&group=day|month` — a year's money per day or per month. */
export const summaryQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  group: z.enum(ACCOUNTING_GROUPS),
})

const periodSchema = z
  .string()
  .trim()
  .refine((v) => periodRange(v) !== null, { message: 'Period must be YYYY-MM-DD or YYYY-MM' })

/**
 * `?period=2026-12-23` (a day) or `?period=2026-12` (a month), plus page/limit for its works and
 * an optional `doctorId` (that doctor's works only).
 */
export const periodQuerySchema = paginationQuerySchema.extend({
  period: periodSchema,
  doctorId: idSchema.optional(),
})

/** The doctor's share of what is left after the lab: 0–100, two decimals at most. */
const percentSchema = z
  .number({ message: 'Percent must be a number' })
  .finite()
  .min(0, { message: 'Percent cannot be negative' })
  .max(100, { message: 'Percent cannot be more than 100' })
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, {
    message: 'Percent can have at most 2 decimals',
  })

export const settingsBodySchema = z.object({ doctorPercent: percentSchema })

/** `?period=` a day or a month, optional `doctorId`, page/limit. */
export const settlementsQuerySchema = periodQuerySchema

export const createSettlementBodySchema = z.object({
  day: isoDateSchema,
  doctorId: idSchema,
  lab: moneyField('Lab'),
  doctorPercent: percentSchema,
})

export const voidSettlementBodySchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, { message: 'A reason is required' })
    .max(500, { message: 'Reason is too long' }),
})

export type SummaryQuery = z.infer<typeof summaryQuerySchema>
export type PeriodQuery = z.infer<typeof periodQuerySchema>
export type SettingsBody = z.infer<typeof settingsBodySchema>
export type SettlementsQuery = z.infer<typeof settlementsQuerySchema>
export type CreateSettlementBody = z.infer<typeof createSettlementBodySchema>
export type VoidSettlementBody = z.infer<typeof voidSettlementBodySchema>
