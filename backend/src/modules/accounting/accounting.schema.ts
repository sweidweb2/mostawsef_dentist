import { z } from 'zod'

import { idSchema } from '../_shared/fields.schema.js'
import { paginationQuerySchema } from '../_shared/pagination.schema.js'
import { ACCOUNTING_GROUPS, periodRange } from './accounting.types.js'

/** `?year=2026&group=day|month` — a year's money per day or per month. */
export const summaryQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  group: z.enum(ACCOUNTING_GROUPS),
})

/**
 * `?period=2026-12-23` (a day) or `?period=2026-12` (a month), plus page/limit for its works and
 * an optional `doctorId` (that doctor's works only).
 */
export const periodQuerySchema = paginationQuerySchema.extend({
  period: z
    .string()
    .trim()
    .refine((v) => periodRange(v) !== null, { message: 'Period must be YYYY-MM-DD or YYYY-MM' }),
  doctorId: idSchema.optional(),
})

export type SummaryQuery = z.infer<typeof summaryQuerySchema>
export type PeriodQuery = z.infer<typeof periodQuerySchema>
