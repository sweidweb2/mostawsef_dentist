import { z } from 'zod'

import { moneySchema, positiveMoneySchema } from '../_shared/money.schema.js'
import { paginationQuerySchema } from '../_shared/pagination.schema.js'
import { PAYMENT_TYPES, WORK_BALANCES, WORK_SORTS } from './works.types.js'

const idSchema = z.string().trim().min(1).max(64)
const dateSchema = z.iso.date({ message: 'Date must be YYYY-MM-DD' })

export const workIdParamsSchema = z.object({ id: idSchema })
export const paymentIdParamsSchema = z.object({ id: idSchema, paymentId: idSchema })

/** Works table: page/limit, sort, and filters (all AND-ed). */
export const listWorksQuerySchema = paginationQuerySchema.extend({
  patientId: idSchema.optional(),
  doctorId: idSchema.optional(),
  workCategoryId: idSchema.optional(),
  balance: z.enum(WORK_BALANCES).optional(),
  /** Patient name or file number, partial match. Blank counts as absent. */
  search: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => v || undefined),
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

export const updateWorkBodySchema = z
  .object({
    patientId: workFields.patientId.optional(),
    doctorId: workFields.doctorId.optional(),
    workCategoryId: workFields.workCategoryId.optional(),
    total: workFields.total.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'At least one field is required',
  })

export const listPaymentsQuerySchema = paginationQuerySchema

const notesSchema = z
  .string()
  .trim()
  .max(500)
  .nullish()
  .transform((v) => (v ? v : null))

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
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'At least one field is required',
  })

export type ListWorksQuery = z.infer<typeof listWorksQuerySchema>
export type CreateWorkBody = z.infer<typeof createWorkBodySchema>
export type UpdateWorkBody = z.infer<typeof updateWorkBodySchema>
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>
export type CreatePaymentBody = z.infer<typeof createPaymentBodySchema>
export type UpdatePaymentBody = z.infer<typeof updatePaymentBodySchema>
