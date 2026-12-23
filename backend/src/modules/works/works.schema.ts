import { z } from 'zod'

import {
  atLeastOneField,
  filterText,
  idParamsSchema,
  idSchema,
  isoDateSchema as dateSchema,
  optionalText,
} from '../_shared/fields.schema.js'
import { moneySchema, positiveMoneySchema } from '../_shared/money.schema.js'
import { paginationQuerySchema } from '../_shared/pagination.schema.js'
import { PAYMENT_TYPES, WORK_BALANCES, WORK_SORTS } from './works.types.js'

export const workIdParamsSchema = idParamsSchema
export const paymentIdParamsSchema = idParamsSchema.extend({ paymentId: idSchema })

/** Works table: page/limit, sort, and filters (all AND-ed). */
export const listWorksQuerySchema = paginationQuerySchema.extend({
  patientId: idSchema.optional(),
  doctorId: idSchema.optional(),
  workCategoryId: idSchema.optional(),
  balance: z.enum(WORK_BALANCES).optional(),
  /** Patient name or file number, partial match. Blank counts as absent. */
  search: filterText(120),
  sort: z.enum(WORK_SORTS).default('newest'),
})

const workFields = {
  patientId: idSchema,
  doctorId: idSchema,
  workCategoryId: idSchema,
  /** USD. Defaults to the category's price on the form, but each work keeps its own. */
  total: moneySchema,
}

export const createWorkBodySchema = z.object(workFields)

export const updateWorkBodySchema = createWorkBodySchema.partial().refine(...atLeastOneField)

export const listPaymentsQuerySchema = paginationQuerySchema

const notesSchema = optionalText(500)

export const createPaymentBodySchema = z.object({
  /** Money received (default) or given back. Fixed once recorded. */
  type: z.enum(PAYMENT_TYPES).default('PAYMENT'),
  amount: positiveMoneySchema,
  paidAt: dateSchema,
  notes: notesSchema,
})

export const updatePaymentBodySchema = z
  .object({
    amount: positiveMoneySchema.optional(),
    paidAt: dateSchema.optional(),
    /** Blank clears the notes; absent leaves them as they are. */
    notes: z
      .string()
      .trim()
      .max(500)
      .nullable()
      .transform((v) => v || null)
      .optional(),
  })
  .refine(...atLeastOneField)

export type ListWorksQuery = z.infer<typeof listWorksQuerySchema>
export type CreateWorkBody = z.infer<typeof createWorkBodySchema>
export type UpdateWorkBody = z.infer<typeof updateWorkBodySchema>
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>
export type CreatePaymentBody = z.infer<typeof createPaymentBodySchema>
export type UpdatePaymentBody = z.infer<typeof updatePaymentBodySchema>
