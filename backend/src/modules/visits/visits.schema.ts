import { z } from 'zod'

import { idParamsSchema, idSchema, isoDateSchema, optionalText } from '../_shared/fields.schema.js'
import { positiveMoneySchema } from '../_shared/money.schema.js'
import { workItemsSchema } from '../works/index.js'

/** `/appointments/:id/visits` */
export const appointmentIdParamsSchema = idParamsSchema

/** `/appointments/:id/visits/:workId` */
export const visitParamsSchema = idParamsSchema.extend({ workId: idSchema })

const visitPaymentSchema = z.object({
  amount: positiveMoneySchema,
  paidAt: isoDateSchema,
  notes: optionalText(500),
})

/**
 * Link an existing work (`workId`) or create one (`newWork`, for the appointment's patient and
 * doctor), with
 * an optional payment taken in the same save. Exactly one of `workId` / `newWork`.
 */
export const createVisitBodySchema = z
  .object({
    workId: idSchema.optional(),
    newWork: z.object({ items: workItemsSchema }).optional(),
    payment: visitPaymentSchema.nullish().transform((v) => v ?? null),
  })
  .refine((v) => (v.workId === undefined) !== (v.newWork === undefined), {
    message: 'Give either workId or newWork',
    path: ['workId'],
  })

export type AppointmentIdParams = z.infer<typeof appointmentIdParamsSchema>
export type VisitParams = z.infer<typeof visitParamsSchema>
export type CreateVisitBody = z.infer<typeof createVisitBodySchema>
