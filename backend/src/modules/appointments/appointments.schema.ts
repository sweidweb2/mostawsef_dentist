import { z } from 'zod'

import { APPOINTMENT_STATUSES } from './appointments.status.js'

const dateSchema = z.iso.date({ message: 'Date must be YYYY-MM-DD' })
const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Time must be HH:MM (24h)' })
const idSchema = z.string().trim().min(1).max(64)
const notesSchema = z.string().trim().max(2000).nullable()

export const appointmentIdParamsSchema = z.object({ id: idSchema })

/** Visible calendar range, `to` exclusive. Capped so one request can't pull years of rows. */
export const listAppointmentsQuerySchema = z
  .object({ from: dateSchema, to: dateSchema })
  .refine((q) => q.from < q.to, { message: '`from` must be before `to`', path: ['to'] })
  .refine((q) => Date.parse(q.to) - Date.parse(q.from) <= 92 * 86_400_000, {
    message: 'Range is limited to 92 days',
    path: ['to'],
  })

const endAfterStart = (v: { startTime?: string; endTime?: string }) =>
  !v.startTime || !v.endTime || v.endTime > v.startTime

export const BLOOD_TYPES = [
  'A_POSITIVE',
  'A_NEGATIVE',
  'B_POSITIVE',
  'B_NEGATIVE',
  'AB_POSITIVE',
  'AB_NEGATIVE',
  'O_POSITIVE',
  'O_NEGATIVE',
] as const

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null))

/** A patient filled in from the appointment form; created together with the appointment. */
export const newPatientSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(120),
  fileNumber: z.string().trim().min(1, 'File number is required').max(40),
  phone: optionalText(40),
  motherName: optionalText(120),
  dateOfBirth: dateSchema.nullish().transform((v) => v ?? null),
  bloodType: z
    .enum(BLOOD_TYPES)
    .nullish()
    .transform((v) => v ?? null),
})

/** Either an existing `patientId` or a `newPatient` to create first — exactly one. */
export const createAppointmentBodySchema = z
  .object({
    date: dateSchema,
    startTime: timeSchema,
    endTime: timeSchema,
    patientId: idSchema.optional(),
    newPatient: newPatientSchema.optional(),
    doctorId: idSchema,
    status: z.enum(APPOINTMENT_STATUSES).optional(),
    notes: notesSchema.optional(),
  })
  .refine((v) => Boolean(v.patientId) !== Boolean(v.newPatient), {
    message: 'Give either an existing patient or a new patient',
    path: ['patientId'],
  })
  .refine(endAfterStart, { message: 'End time must be after start time', path: ['endTime'] })

export const updateAppointmentBodySchema = z
  .object({
    date: dateSchema.optional(),
    startTime: timeSchema.optional(),
    endTime: timeSchema.optional(),
    patientId: idSchema.optional(),
    doctorId: idSchema.optional(),
    status: z.enum(APPOINTMENT_STATUSES).optional(),
    notes: notesSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })
  .refine(endAfterStart, { message: 'End time must be after start time', path: ['endTime'] })

export const patientOptionsQuerySchema = z.object({
  search: z.string().trim().max(100).optional().default(''),
})

export type PatientOptionsQuery = z.infer<typeof patientOptionsQuerySchema>
export type ListAppointmentsQuery = z.infer<typeof listAppointmentsQuerySchema>
export type NewPatientBody = z.infer<typeof newPatientSchema>
export type CreateAppointmentBody = z.infer<typeof createAppointmentBodySchema>
export type UpdateAppointmentBody = z.infer<typeof updateAppointmentBodySchema>
