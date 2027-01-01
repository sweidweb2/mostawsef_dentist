import { z } from 'zod'

import { idParamsSchema, idSchema } from '../_shared/fields.schema.js'
import { workItemsSchema } from '../works/index.js'

/** `/appointments/:id/visits` */
export const appointmentIdParamsSchema = idParamsSchema

/** `/appointments/:id/visits/:workId` */
export const visitParamsSchema = idParamsSchema.extend({ workId: idSchema })

/**
 * Link an existing work (`workId`) or create one (`newWork`, for the appointment's patient and
 * doctor). Exactly one of `workId` / `newWork`. `separate` asks for a second work of the
 * appointment on purpose (a separate bill). Payments go through the work (`/works/:id/payments`).
 */
export const createVisitBodySchema = z
  .object({
    workId: idSchema.optional(),
    newWork: z.object({ items: workItemsSchema }).optional(),
    separate: z.boolean().default(false),
  })
  .refine((v) => (v.workId === undefined) !== (v.newWork === undefined), {
    message: 'Give either workId or newWork',
    path: ['workId'],
  })

export type AppointmentIdParams = z.infer<typeof appointmentIdParamsSchema>
export type VisitParams = z.infer<typeof visitParamsSchema>
export type CreateVisitBody = z.infer<typeof createVisitBodySchema>
