import { z } from 'zod'

import { paginationQuerySchema } from '../_shared/pagination.schema.js'
import { APPOINTMENT_STATUSES } from '../appointments/appointments.status.js'

const idSchema = z.string().trim().min(1).max(64)

export const PATIENT_SORTS = ['name', 'fileNumber', 'newest', 'oldest'] as const

export const patientIdParamsSchema = z.object({ id: idSchema })

/** Optional text filter; blank counts as absent. */
const textFilter = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined)

/**
 * Patients table: page/limit, sort, and the lookup fields used to find one patient. Every given
 * field must match (AND). Names match word by word, so `ali sweid` finds `Ali Hassan Sweid`.
 */
export const listPatientsQuerySchema = paginationQuerySchema.extend({
  fullName: textFilter(120),
  motherName: textFilter(120),
  /** Partial match. */
  phone: textFilter(40),
  /** Exact day, `YYYY-MM-DD`. */
  dateOfBirth: z.iso.date({ message: 'Date of birth must be YYYY-MM-DD' }).optional(),
  sort: z.enum(PATIENT_SORTS).default('name'),
})

/** A patient's visits: page/limit, status / doctor filters, date order. */
export const listPatientVisitsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(APPOINTMENT_STATUSES).optional(),
  doctorId: idSchema.optional(),
  sort: z.enum(['newest', 'oldest']).default('newest'),
})

export type PatientSort = (typeof PATIENT_SORTS)[number]
export type ListPatientsQuery = z.infer<typeof listPatientsQuerySchema>
export type ListPatientVisitsQuery = z.infer<typeof listPatientVisitsQuerySchema>
