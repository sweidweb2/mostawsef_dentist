import { Field, FieldError, FieldLabel } from '@/components/forms'
import { BirthDatePicker } from '@/components/ui/birth-date-picker'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useI18n } from '@/i18n'
import type { BloodType } from '@/services/appointments'

import { BLOOD_TYPE_LABELS } from '../appointments/bloodTypes'
import type { PatientFieldErrors, PatientFieldsState } from './patientForm'

type PatientFieldsProps = {
  value: PatientFieldsState
  onChange: <K extends keyof PatientFieldsState>(key: K, value: PatientFieldsState[K]) => void
  errors: PatientFieldErrors
  /** Prefix of the inputs' ids (two forms can't share ids on one page). */
  idPrefix: string
  autoFocus?: boolean
}

/** Name, file number, phone, mother's name, birth date and blood type of a patient. */
export function PatientFields({
  value,
  onChange,
  errors,
  idPrefix,
  autoFocus,
}: PatientFieldsProps) {
  const { t } = useI18n()
  const id = (field: string) => `${idPrefix}-${field}`
  // Isolated LTR, so "A+" never reads "+A" in Arabic.
  const bloodItems = Object.fromEntries(
    Object.entries(BLOOD_TYPE_LABELS).map(([key, label]) => [key, `⁦${label}⁩`]),
  )
  return (
    <>
      <Field className="col-span-2" data-invalid={Boolean(errors.fullName) || undefined}>
        <FieldLabel htmlFor={id('name')}>{t('appointments.fullName')}</FieldLabel>
        <Input
          id={id('name')}
          value={value.fullName}
          onChange={(e) => onChange('fullName', e.target.value)}
          aria-invalid={Boolean(errors.fullName) || undefined}
          autoFocus={autoFocus}
        />
        <FieldError>{errors.fullName}</FieldError>
      </Field>
      <Field data-invalid={Boolean(errors.fileNumber) || undefined}>
        <FieldLabel htmlFor={id('file')}>{t('appointments.fileNumber')}</FieldLabel>
        <Input
          id={id('file')}
          value={value.fileNumber}
          onChange={(e) => onChange('fileNumber', e.target.value)}
          aria-invalid={Boolean(errors.fileNumber) || undefined}
        />
        <FieldError>{errors.fileNumber}</FieldError>
      </Field>
      <Field data-invalid={Boolean(errors.phone) || undefined}>
        <FieldLabel htmlFor={id('phone')}>{t('appointments.phone')}</FieldLabel>
        <Input
          id={id('phone')}
          type="tel"
          dir="ltr"
          className="rtl:text-right"
          value={value.phone}
          onChange={(e) => onChange('phone', e.target.value)}
          aria-invalid={Boolean(errors.phone) || undefined}
        />
        <FieldError>{errors.phone}</FieldError>
      </Field>
      <Field className="col-span-2" data-invalid={Boolean(errors.motherName) || undefined}>
        <FieldLabel htmlFor={id('mother')}>{t('appointments.motherName')}</FieldLabel>
        <Input
          id={id('mother')}
          value={value.motherName}
          onChange={(e) => onChange('motherName', e.target.value)}
          aria-invalid={Boolean(errors.motherName) || undefined}
        />
        <FieldError>{errors.motherName}</FieldError>
      </Field>
      <Field data-invalid={Boolean(errors.dateOfBirth) || undefined}>
        <FieldLabel htmlFor={id('dob')}>{t('appointments.dateOfBirth')}</FieldLabel>
        <BirthDatePicker
          id={id('dob')}
          value={value.dateOfBirth}
          onChange={(v) => onChange('dateOfBirth', v)}
          aria-invalid={Boolean(errors.dateOfBirth) || undefined}
        />
        <FieldError>{errors.dateOfBirth}</FieldError>
      </Field>
      <Field>
        <FieldLabel htmlFor={id('blood')}>{t('appointments.bloodType')}</FieldLabel>
        <Select
          items={bloodItems}
          value={value.bloodType || null}
          onValueChange={(v) =>
            onChange('bloodType', ((v as string | null) ?? '') as BloodType | '')
          }
        >
          <SelectTrigger id={id('blood')} className="w-full">
            <SelectValue placeholder={t('common.unknown')} />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(BLOOD_TYPE_LABELS).map(([key, label]) => (
              <SelectItem key={key} value={key}>
                <bdi dir="ltr">{label}</bdi>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </>
  )
}
