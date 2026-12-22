import { z } from 'zod'

import { paginationQuerySchema } from '../_shared/pagination.schema.js'

const idSchema = z.string().trim().min(1).max(64)
const nameSchema = z.string().trim().min(1, { message: 'Name is required' }).max(120)
const phoneSchema = z
  .string()
  .trim()
  .max(40)
  .transform((v) => (v === '' ? null : v))
  .nullable()

export const doctorIdParamsSchema = z.object({ id: idSchema })

export const listDoctorsQuerySchema = paginationQuerySchema

/** `YYYY-MM` — the calendar month the stats cover. */
export const doctorStatsQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Month must be YYYY-MM' }),
})

export const createDoctorBodySchema = z.object({
  name: nameSchema,
  phone: phoneSchema.optional(),
})

export const updateDoctorBodySchema = z
  .object({ name: nameSchema.optional(), phone: phoneSchema.optional() })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })

export type ListDoctorsQuery = z.infer<typeof listDoctorsQuerySchema>
export type DoctorStatsQuery = z.infer<typeof doctorStatsQuerySchema>
export type CreateDoctorBody = z.infer<typeof createDoctorBodySchema>
export type UpdateDoctorBody = z.infer<typeof updateDoctorBodySchema>
