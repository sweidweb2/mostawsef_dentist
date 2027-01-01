import { z } from 'zod'

import type { Translate } from '@/i18n'
import type { BloodType, NewPatientInput } from '@/services/appointments'
import type { Patient } from '@/services/patients'

import { toDateKey } from '../appointments/status'

/** A patient's own fields as typed in a form (blank = not given). */
export type PatientFieldsState = {
  fullName: string
  fileNumber: string
  phone: string
  motherName: string
  dateOfBirth: string
  bloodType: BloodType | ''
}

export const EMPTY_PATIENT_FIELDS: PatientFieldsState = {
  fullName: '',
  fileNumber: '',
  phone: '',
  motherName: '',
  dateOfBirth: '',
  bloodType: '',
}

/** Fields with a validation message of their own (every typed one; blood type is a choice). */
export type PatientFieldErrors = Partial<
  Record<'fullName' | 'fileNumber' | 'phone' | 'motherName' | 'dateOfBirth', string | undefined>
>

const orNull = (v: string) => (v.trim() ? v.trim() : null)

/** The form state as the API takes it (trimmed; blanks become null). */
export function toPatientInput(value: PatientFieldsState): NewPatientInput {
  return {
    fullName: value.fullName.trim(),
    fileNumber: orNull(value.fileNumber),
    phone: orNull(value.phone),
    motherName: orNull(value.motherName),
    dateOfBirth: value.dateOfBirth || null,
    bloodType: value.bloodType || null,
  }
}

/** A birth date is today at the latest (blank is fine). */
export const isBirthDateValid = (dateOfBirth: string, now = new Date()) =>
  dateOfBirth === '' || dateOfBirth <= toDateKey(now)

/** A saved patient's own fields as the form shows them (blanks for what isn't recorded). */
export const patientFieldsOf = (patient: Patient): PatientFieldsState => ({
  fullName: patient.fullName,
  fileNumber: patient.fileNumber ?? '',
  phone: patient.phone ?? '',
  motherName: patient.motherName ?? '',
  dateOfBirth: patient.dateOfBirth ?? '',
  bloodType: patient.bloodType ?? '',
})

/** A patient's own fields, checked (built per language: the messages are what the form shows). */
export const patientFieldsSchema = (t: Translate) =>
  z.object({
    fullName: z
      .string()
      .trim()
      .min(1, t('appointments.errors.fullNameRequired'))
      .max(120, t('appointments.errors.nameTooLong')),
    fileNumber: z.string().trim().max(40, t('appointments.errors.fileNumberTooLong')),
    phone: z.string().max(40, t('appointments.errors.phoneTooLong')),
    motherName: z.string().max(120, t('appointments.errors.nameTooLong')),
    dateOfBirth: z
      .string()
      .refine((v) => isBirthDateValid(v), t('appointments.errors.birthDateFuture')),
    bloodType: z.string(),
  })
