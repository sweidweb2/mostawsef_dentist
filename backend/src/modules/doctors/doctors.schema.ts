import { z } from 'zod'

import { atLeastOneField, idParamsSchema } from '../_shared/fields.schema.js'
import { paginationQuerySchema } from '../_shared/pagination.schema.js'

const nameSchema = z.string().trim().min(1, { message: 'Name is required' }).max(120)
const phoneSchema = z
  .string()
  .trim()
  .max(40)
  .transform((v) => (v === '' ? null : v))
  .nullable()

export const doctorIdParamsSchema = idParamsSchema

export const listDoctorsQuerySchema = paginationQuerySchema

/** `YYYY-MM` — the calendar month the stats cover. */
export const doctorStatsQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Month must be YYYY-MM' }),
})

export const createDoctorBodySchema = z.object({
  name: nameSchema,
  phone: phoneSchema.optional(),
  isActive: z.boolean().optional(),
})

export const updateDoctorBodySchema = z
  .object({
    name: nameSchema.optional(),
    phone: phoneSchema.optional(),
    isActive: z.boolean().optional(),
    /**
     * With `isActive: false`: also delete the doctor's appointments that haven't started (and
     * their links to works). Without it, deactivating a doctor who has some is refused.
     */
    deleteUpcoming: z.boolean().optional(),
  })
  .refine(({ deleteUpcoming: _, ...fields }) => atLeastOneField[0](fields), atLeastOneField[1])

export type ListDoctorsQuery = z.infer<typeof listDoctorsQuerySchema>
export type DoctorStatsQuery = z.infer<typeof doctorStatsQuerySchema>
export type CreateDoctorBody = z.infer<typeof createDoctorBodySchema>
export type UpdateDoctorBody = z.infer<typeof updateDoctorBodySchema>
