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
import {
  itemsTotal,
  MAX_ITEM_QUANTITY,
  MAX_MONEY,
  MAX_WORK_ITEMS,
  PAYMENT_TYPES,
  WORK_BALANCES,
  WORK_SORTS,
} from './works.types.js'
import { CHART_TYPES, MAX_ITEM_TEETH, TOOTH_CODE_PATTERN } from './works.types.js'

export const workIdParamsSchema = idParamsSchema
export const paymentIdParamsSchema = idParamsSchema.extend({ paymentId: idSchema })

/** Works table: page/limit, sort, and filters (all AND-ed). */
export const listWorksQuerySchema = paginationQuerySchema.extend({
  patientId: idSchema.optional(),
  doctorId: idSchema.optional(),
  /** Works that include this category. */
  workCategoryId: idSchema.optional(),
  balance: z.enum(WORK_BALANCES).optional(),
  /** Patient name or file number, partial match. Blank counts as absent. */
  search: filterText(120),
  sort: z.enum(WORK_SORTS).default('newest'),
})

const workItemSchema = z.object({
  workCategoryId: idSchema,
  /** USD unit price. Defaults to the category's price on the form; each work keeps its own. */
  price: moneySchema,
  quantity: z.number().int().min(1).max(MAX_ITEM_QUANTITY),
  /** Needed with teeth; ignored (stored as null) without. */
  chartType: z.enum(CHART_TYPES).nullable().optional(),
  /**
   * FDI codes. Absent keeps an edited item's saved teeth; `[]` clears them. Whether they fit the
   * chart and the category is checked by the service (`resolveItemTeeth`).
   */
  teeth: z
    .array(z.string().regex(TOOTH_CODE_PATTERN, { message: 'Not a valid tooth code' }))
    .max(MAX_ITEM_TEETH)
    .refine((teeth) => new Set(teeth).size === teeth.length, {
      message: 'Each tooth can appear only once',
    })
    .optional(),
})

/** 1–20 items, each category once, and a total that fits a money column. */
export const workItemsSchema = z
  .array(workItemSchema)
  .min(1, { message: 'A work needs at least one category' })
  .max(MAX_WORK_ITEMS, { message: `A work can have at most ${MAX_WORK_ITEMS} categories` })
  .refine((items) => new Set(items.map((i) => i.workCategoryId)).size === items.length, {
    message: 'Each category can appear only once; raise its quantity instead',
  })
  .refine((items) => itemsTotal(items) <= MAX_MONEY, { message: 'Total is too large' })

const workFields = {
  patientId: idSchema,
  doctorId: idSchema,
  /** The total is the sum of the items; it is never sent. */
  items: workItemsSchema,
}

export const createWorkBodySchema = z.object(workFields)

/**
 * Any field; `items` replaces the whole list. `appointmentId`: the edit is made from that
 * appointment (the work must be linked to it), so new items and teeth are done on its day. It is
 * not a change on its own: at least one work field is still needed.
 */
export const updateWorkBodySchema = createWorkBodySchema
  .partial()
  .extend({ appointmentId: idSchema.optional() })
  .refine(({ appointmentId: _, ...fields }) => atLeastOneField[0](fields), atLeastOneField[1])

/**
 * `DELETE /works/:id`: the payments the confirmation showed (count and net paid in cents). The
 * delete is refused when they changed since, so nobody deletes money they weren't shown.
 */
export const deleteWorkQuerySchema = z.object({
  payments: z.coerce.number().int().min(0),
  cents: z.coerce.number().int(),
})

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

/** One tooth's history for a patient: every item that included it, newest first. */
export const toothHistoryQuerySchema = paginationQuerySchema.extend({
  patientId: idSchema,
  tooth: z.string().regex(TOOTH_CODE_PATTERN, { message: 'Not a valid tooth code' }),
})

/** Which teeth of a patient have any treatment recorded (at most every tooth: no paging). */
export const patientTeethQuerySchema = z.object({ patientId: idSchema })

export type ToothHistoryQuery = z.infer<typeof toothHistoryQuerySchema>
export type PatientTeethQuery = z.infer<typeof patientTeethQuerySchema>
export type ListWorksQuery = z.infer<typeof listWorksQuerySchema>
export type CreateWorkBody = z.infer<typeof createWorkBodySchema>
export type UpdateWorkBody = z.infer<typeof updateWorkBodySchema>
export type DeleteWorkQuery = z.infer<typeof deleteWorkQuerySchema>
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>
export type CreatePaymentBody = z.infer<typeof createPaymentBodySchema>
export type UpdatePaymentBody = z.infer<typeof updatePaymentBodySchema>
