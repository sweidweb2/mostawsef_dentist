import { z } from 'zod'

import { PATIENT_SORTS, type PatientSort } from '../../../../shared/src/patients.js'
import { filterText, idParamsSchema, idSchema } from '../_shared/fields.schema.js'
import { paginationQuerySchema } from '../_shared/pagination.schema.js'
import { APPOINTMENT_STATUSES } from '../appointments/appointments.status.js'

export const patientIdParamsSchema = idParamsSchema

/**
 * Patients table: page/limit, sort, and the lookup fields used to find one patient. Every given
 * field must match (AND). Names match word by word, so `ali sweid` finds `Ali Hassan Sweid`.
 */
export const listPatientsQuerySchema = paginationQuerySchema.extend({
  fullName: filterText(120),
  motherName: filterText(120),
  /** Partial match. */
  phone: filterText(40),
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

export type { PatientSort }
export type ListPatientsQuery = z.infer<typeof listPatientsQuerySchema>
export type ListPatientVisitsQuery = z.infer<typeof listPatientVisitsQuerySchema>
