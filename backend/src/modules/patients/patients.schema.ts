import { z } from 'zod'

import { BLOOD_TYPES } from '../../../../shared/src/appointments.js'
import {
  PATIENT_SORTS,
  PATIENT_STATUSES,
  type PatientSort,
} from '../../../../shared/src/patients.js'
import {
  atLeastOneField,
  filterText,
  idParamsSchema,
  idSchema,
  isoDateSchema,
  optionalText,
} from '../_shared/fields.schema.js'
import { paginationQuerySchema } from '../_shared/pagination.schema.js'
import { APPOINTMENT_STATUSES, toDateKey } from './patients.types.js'

export const patientIdParamsSchema = idParamsSchema

/**
 * Patients table: page/limit, sort, and the lookup fields used to find one patient. Every given
 * field must match (AND). Names match word by word, so `ali sweid` finds `Ali Hassan Sweid`.
 * Only active patients unless `status` asks for the inactive ones (or all).
 */
export const listPatientsQuerySchema = paginationQuerySchema.extend({
  fullName: filterText(120),
  motherName: filterText(120),
  /** Partial match. */
  phone: filterText(40),
  /** Exact day, `YYYY-MM-DD`. */
  dateOfBirth: z.iso.date({ message: 'Date of birth must be YYYY-MM-DD' }).optional(),
  sort: z.enum(PATIENT_SORTS).default('name'),
  status: z.enum(PATIENT_STATUSES).default('active'),
})

/** A patient's visits: page/limit, status / doctor filters, date order. */
export const listPatientVisitsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(APPOINTMENT_STATUSES).optional(),
  doctorId: idSchema.optional(),
  sort: z.enum(['newest', 'oldest']).default('newest'),
})

/** A birth date: a real `YYYY-MM-DD` day, today at the latest (the clinic's local day). */
const birthDateSchema = isoDateSchema.refine((day) => day <= toDateKey(new Date()), {
  message: 'Date of birth cannot be in the future',
})

/** A patient's own fields, as written from the appointment form or the details page. */
export const patientFieldsSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(120),
  /** Optional: blank = the patient has no file number. */
  fileNumber: optionalText(40),
  phone: optionalText(40),
  motherName: optionalText(120),
  dateOfBirth: birthDateSchema.nullish().transform((v) => v ?? null),
  bloodType: z
    .enum(BLOOD_TYPES)
    .nullish()
    .transform((v) => v ?? null),
})

/**
 * Corrections from the details page: any field (blank optional fields are cleared), or
 * `isActive` to deactivate / reactivate the patient.
 */
export const updatePatientBodySchema = patientFieldsSchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .refine(...atLeastOneField)

export type { PatientSort }
export type PatientFields = z.infer<typeof patientFieldsSchema>
export type UpdatePatientBody = z.infer<typeof updatePatientBodySchema>
export type ListPatientsQuery = z.infer<typeof listPatientsQuerySchema>
export type ListPatientVisitsQuery = z.infer<typeof listPatientVisitsQuerySchema>
