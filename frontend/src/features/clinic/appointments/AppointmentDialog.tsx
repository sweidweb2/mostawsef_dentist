import { type FormEvent, memo, useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { Search, UserPlus } from 'lucide-react'
import { z } from 'zod'

import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Form,
} from '@/components/forms'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { type Translate, useI18n } from '@/i18n'
import { type FieldErrors, parseForm } from '@/lib/form'
import { queryKeys } from '@/lib/query'
import type {
  AppointmentStatus,
  BloodType,
  DoctorOption,
  NewPatientInput,
  PatientOption,
} from '@/services/appointments'
import { listAppointmentWorks } from '@/services/visits'

import { FormDialogFooter } from '../components/FormDialogFooter'
import { AppointmentWorkPanel } from './AppointmentWorkPanel'
import { AppointmentWorks } from './AppointmentWorks'
import { BLOOD_TYPE_LABELS } from './bloodTypes'
import { PatientPicker } from './PatientPicker'
import { allowedStatuses, STATUS_META, statusForSlot } from './status'
import type { CalendarAppointment } from './useAppointments'

/** What the form submits (validated); the page turns it into an optimistic mutation. */
export type AppointmentFormValues = {
  date: string
  startTime: string
  endTime: string
  doctor: DoctorOption
  status: AppointmentStatus
  notes: string | null
} & ({ patient: PatientOption; newPatient: null } | { patient: null; newPatient: NewPatientInput })

type NewPatientState = {
  fullName: string
  fileNumber: string
  phone: string
  motherName: string
  dateOfBirth: string
  bloodType: BloodType | ''
}

const EMPTY_NEW_PATIENT: NewPatientState = {
  fullName: '',
  fileNumber: '',
  phone: '',
  motherName: '',
  dateOfBirth: '',
  bloodType: '',
}

export type AppointmentDialogState =
  | {
      mode: 'create'
      date: string
      startTime: string
      endTime: string
      /** Chosen in advance (scheduling from a patient's row); still changeable. */
      patient?: PatientOption
    }
  | { mode: 'edit'; appointment: CalendarAppointment }
  | null

type FormState = {
  date: string
  startTime: string
  endTime: string
  patientMode: 'existing' | 'new'
  patient: PatientOption | null
  newPatient: NewPatientState
  doctorId: string
  status: AppointmentStatus
  notes: string
}

/** Built per language: the messages are what the form shows. */
const formSchema = (t: Translate) =>
  z
    .object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, t('appointments.errors.dateRequired')),
      startTime: z.string().regex(/^\d{2}:\d{2}$/, t('appointments.errors.startRequired')),
      endTime: z.string().regex(/^\d{2}:\d{2}$/, t('appointments.errors.endRequired')),
      patientMode: z.enum(['existing', 'new']),
      patient: z
        .object({ id: z.string() }, { message: t('appointments.errors.choosePatient') })
        .nullable(),
      newPatient: z.object({
        fullName: z.string(),
        fileNumber: z.string(),
        phone: z.string().max(40, t('appointments.errors.phoneTooLong')),
        motherName: z.string().max(120, t('appointments.errors.nameTooLong')),
        dateOfBirth: z.string(),
        bloodType: z.string(),
      }),
      doctorId: z.string().min(1, t('appointments.errors.chooseDoctor')),
      status: z.string(),
      notes: z.string().max(2000, t('appointments.errors.notesTooLong')),
    })
    .refine((v) => v.patientMode === 'new' || v.patient !== null, {
      message: t('appointments.errors.choosePatient'),
      path: ['patient'],
    })
    .refine((v) => v.patientMode === 'existing' || v.newPatient.fullName.trim() !== '', {
      message: t('appointments.errors.fullNameRequired'),
      path: ['newFullName'],
    })
    .refine((v) => v.patientMode === 'existing' || v.newPatient.fileNumber.trim() !== '', {
      message: t('appointments.errors.fileNumberRequired'),
      path: ['newFileNumber'],
    })
    .refine((v) => v.endTime > v.startTime, {
      message: t('appointments.errors.endAfterStart'),
      path: ['endTime'],
    })

type FormField =
  | 'date'
  | 'startTime'
  | 'endTime'
  | 'patient'
  | 'newFullName'
  | 'newFileNumber'
  | 'doctorId'
  | 'status'
  | 'notes'

const orNull = (v: string) => (v.trim() ? v.trim() : null)

function initialState(state: NonNullable<AppointmentDialogState>, now: Date): FormState {
  if (state.mode === 'edit') {
    const a = state.appointment
    return {
      date: a.date,
      startTime: a.startTime,
      endTime: a.endTime,
      patientMode: 'existing',
      patient: { ...a.patient, phone: null },
      newPatient: EMPTY_NEW_PATIENT,
      doctorId: a.doctorId,
      status: a.status,
      notes: a.notes ?? '',
    }
  }
  const slot = { date: state.date, startTime: state.startTime, endTime: state.endTime }
  return {
    ...slot,
    patientMode: 'existing',
    patient: state.patient ?? null,
    newPatient: EMPTY_NEW_PATIENT,
    doctorId: '',
    status: statusForSlot(slot, null, now),
    notes: '',
  }
}

type AppointmentDialogProps = {
  state: AppointmentDialogState
  doctors: DoctorOption[]
  onClose: () => void
  onSubmit: (values: AppointmentFormValues) => void
  onDelete: (id: string) => void
}

/** Typing in the form re-renders the dialog; the works list and add-work panel skip it. */
const MemoAppointmentWorks = memo(AppointmentWorks)
const MemoAppointmentWorkPanel = memo(AppointmentWorkPanel)

/** Create / edit / delete an appointment. Submitting closes at once — the save is optimistic. */
export function AppointmentDialog({
  state,
  doctors,
  onClose,
  onSubmit,
  onDelete,
}: AppointmentDialogProps) {
  const { t } = useI18n()
  const [form, setForm] = useState<FormState | null>(null)
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  const [isAddingWork, setIsAddingWork] = useState(false)

  useEffect(() => {
    setForm(state ? initialState(state, new Date()) : null)
    setErrors({})
    setIsAddingWork(false)
  }, [state])

  // Works of a saved appointment (an optimistic one has no server id yet).
  const saved = state?.mode === 'edit' && !state.appointment.optimistic ? state.appointment : null
  const visits = useQuery({
    queryKey: queryKeys.visits.list(saved?.id ?? ''),
    queryFn: ({ signal }) => listAppointmentWorks(saved!.id, signal),
    enabled: saved !== null,
  })
  const linkedWorks = useMemo(() => visits.data?.works ?? [], [visits.data])
  const linkedIds = useMemo(() => linkedWorks.map((w) => w.id), [linkedWorks])
  const openWorkPanel = useCallback(() => setIsAddingWork(true), [])
  const closeWorkPanel = useCallback(() => setIsAddingWork(false), [])
  // Linked works belong to this patient and doctor: changing either waits until they're removed.
  const hasWorks = linkedWorks.length > 0

  const slot = form ? { date: form.date, startTime: form.startTime, endTime: form.endTime } : null
  const statusOptions = useMemo(
    () => (slot && slot.date && slot.endTime ? allowedStatuses(slot, new Date()) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recompute when the slot changes
    [slot?.date, slot?.startTime, slot?.endTime],
  )

  // Moving the time keeps the status valid: an unavailable choice falls back to the automatic one.
  useEffect(() => {
    if (!form || statusOptions.length === 0 || statusOptions.includes(form.status)) return
    const previous = state?.mode === 'edit' ? state.appointment.status : null
    setForm({ ...form, status: statusForSlot(form, previous, new Date()) })
  }, [form, statusOptions, state])

  if (!state || !form) {
    return <Dialog open={false} />
  }

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev))

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!form) return
    const parsed = parseForm(formSchema(t), form)
    if (!parsed.success) {
      setErrors(parsed.fieldErrors)
      return
    }
    const doctor = doctors.find((d) => d.id === form.doctorId)
    if (!doctor) {
      setErrors({ doctorId: t('appointments.errors.chooseDoctor') })
      return
    }
    const common = {
      date: form.date,
      startTime: form.startTime,
      endTime: form.endTime,
      doctor,
      status: form.status,
      notes: orNull(form.notes),
    }
    if (form.patientMode === 'new') {
      const np = form.newPatient
      onSubmit({
        ...common,
        patient: null,
        newPatient: {
          fullName: np.fullName.trim(),
          fileNumber: np.fileNumber.trim(),
          phone: orNull(np.phone),
          motherName: orNull(np.motherName),
          dateOfBirth: np.dateOfBirth || null,
          bloodType: np.bloodType || null,
        },
      })
    } else if (form.patient) {
      onSubmit({ ...common, patient: form.patient, newPatient: null })
    }
  }

  const isEdit = state.mode === 'edit'
  const isNewPatient = form.patientMode === 'new'
  const patientToggleLabel = isNewPatient
    ? t('appointments.pickExistingPatient')
    : t('appointments.addNewPatient')
  const setNew = <K extends keyof NewPatientState>(key: K, value: NewPatientState[K]) =>
    setForm((prev) => (prev ? { ...prev, newPatient: { ...prev.newPatient, [key]: value } } : prev))
  const doctorItems = Object.fromEntries(doctors.map((d) => [d.id, d.name]))
  const statusItems = Object.fromEntries(
    statusOptions.map((s) => [s, t(`appointmentStatus.${s}`)]),
  ) as Record<string, string>

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(
          'max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md',
          isAddingWork && 'md:max-w-4xl',
        )}
      >
        <div className={cn('grid gap-4', isAddingWork && 'md:grid-cols-2 md:gap-6')}>
          <div className="flex min-w-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>
                {isEdit ? t('appointments.editAppointment') : t('appointments.newAppointment')}
              </DialogTitle>
              <DialogDescription>
                {isEdit ? t('appointments.editDescription') : t('appointments.createDescription')}
              </DialogDescription>
            </DialogHeader>

            <Form onSubmit={submit} noValidate className="gap-4">
              <FieldGroup>
                <Field data-invalid={Boolean(errors.patient) || undefined}>
                  <FieldLabel htmlFor={isNewPatient ? 'new-patient-name' : 'appointment-patient'}>
                    {isNewPatient ? t('appointments.newPatient') : t('appointments.patient')}
                  </FieldLabel>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      {isNewPatient ? (
                        <NewPatientFields
                          value={form.newPatient}
                          onChange={setNew}
                          errors={errors}
                        />
                      ) : hasWorks && form.patient ? (
                        <Input
                          id="appointment-patient"
                          value={form.patient.fullName}
                          readOnly
                          aria-describedby="appointment-patient-locked"
                        />
                      ) : (
                        <PatientPicker
                          id="appointment-patient"
                          value={form.patient}
                          onChange={(p) => set('patient', p)}
                          invalid={Boolean(errors.patient)}
                        />
                      )}
                    </div>
                    {isEdit ? null : (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={patientToggleLabel}
                        title={patientToggleLabel}
                        aria-pressed={isNewPatient}
                        onClick={() => {
                          set('patientMode', isNewPatient ? 'existing' : 'new')
                          setErrors({})
                        }}
                      >
                        {isNewPatient ? <Search aria-hidden /> : <UserPlus aria-hidden />}
                      </Button>
                    )}
                  </div>
                  {hasWorks ? (
                    <FieldDescription id="appointment-patient-locked">
                      {t('appointments.works.patientLocked')}
                    </FieldDescription>
                  ) : null}
                  <FieldError>{errors.patient}</FieldError>
                </Field>

                <Field data-invalid={Boolean(errors.doctorId) || undefined}>
                  <FieldLabel htmlFor="appointment-doctor">{t('appointments.doctor')}</FieldLabel>
                  <Select
                    items={doctorItems}
                    value={form.doctorId || null}
                    onValueChange={(v) => set('doctorId', (v as string | null) ?? '')}
                    disabled={hasWorks}
                  >
                    <SelectTrigger
                      id="appointment-doctor"
                      className="w-full"
                      aria-invalid={Boolean(errors.doctorId) || undefined}
                      aria-describedby={hasWorks ? 'appointment-doctor-locked' : undefined}
                    >
                      <SelectValue
                        placeholder={
                          doctors.length
                            ? t('appointments.chooseDoctor')
                            : t('appointments.noDoctorsYet')
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {doctors.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {hasWorks ? (
                    <FieldDescription id="appointment-doctor-locked">
                      {t('appointments.works.doctorLocked')}
                    </FieldDescription>
                  ) : null}
                  <FieldError>{errors.doctorId}</FieldError>
                </Field>

                <div className="grid grid-cols-3 gap-3">
                  <Field data-invalid={Boolean(errors.date) || undefined}>
                    <FieldLabel htmlFor="appointment-date">{t('appointments.date')}</FieldLabel>
                    <Input
                      id="appointment-date"
                      type="date"
                      value={form.date}
                      onChange={(e) => set('date', e.target.value)}
                    />
                    <FieldError>{errors.date}</FieldError>
                  </Field>
                  <Field data-invalid={Boolean(errors.startTime) || undefined}>
                    <FieldLabel htmlFor="appointment-start">{t('appointments.start')}</FieldLabel>
                    <Input
                      id="appointment-start"
                      type="time"
                      step={300}
                      value={form.startTime}
                      onChange={(e) => set('startTime', e.target.value)}
                    />
                    <FieldError>{errors.startTime}</FieldError>
                  </Field>
                  <Field data-invalid={Boolean(errors.endTime) || undefined}>
                    <FieldLabel htmlFor="appointment-end">{t('appointments.end')}</FieldLabel>
                    <Input
                      id="appointment-end"
                      type="time"
                      step={300}
                      value={form.endTime}
                      onChange={(e) => set('endTime', e.target.value)}
                    />
                    <FieldError>{errors.endTime}</FieldError>
                  </Field>
                </div>

                <Field>
                  <FieldLabel htmlFor="appointment-status">{t('appointments.status')}</FieldLabel>
                  <Select
                    items={statusItems}
                    value={form.status}
                    onValueChange={(v) => v && set('status', v as AppointmentStatus)}
                  >
                    <SelectTrigger id="appointment-status" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {statusOptions.map((s) => (
                        <SelectItem key={s} value={s}>
                          <span
                            className="size-2 rounded-full"
                            style={{ backgroundColor: STATUS_META[s].color }}
                            aria-hidden
                          />
                          {t(`appointmentStatus.${s}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field data-invalid={Boolean(errors.notes) || undefined}>
                  <FieldLabel htmlFor="appointment-notes">{t('appointments.notes')}</FieldLabel>
                  <Textarea
                    id="appointment-notes"
                    rows={3}
                    value={form.notes}
                    onChange={(e) => set('notes', e.target.value)}
                  />
                  <FieldError>{errors.notes}</FieldError>
                </Field>

                {saved ? (
                  <MemoAppointmentWorks
                    appointment={saved}
                    works={linkedWorks}
                    isLoading={visits.isPending}
                    isAdding={isAddingWork}
                    onAdd={openWorkPanel}
                  />
                ) : null}
              </FieldGroup>

              <FormDialogFooter
                isEdit={isEdit}
                onDelete={isEdit ? () => onDelete(state.appointment.id) : undefined}
                onCancel={onClose}
              />
            </Form>
          </div>

          {saved && isAddingWork ? (
            <MemoAppointmentWorkPanel
              appointment={saved}
              linkedIds={linkedIds}
              onClose={closeWorkPanel}
            />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}

type NewPatientFieldsProps = {
  value: NewPatientState
  onChange: <K extends keyof NewPatientState>(key: K, value: NewPatientState[K]) => void
  errors: FieldErrors<FormField>
}

/** Patient details typed in the appointment form; the API creates the patient, then the visit. */
function NewPatientFields({ value, onChange, errors }: NewPatientFieldsProps) {
  const { t } = useI18n()
  // Isolated LTR, so "A+" never reads "+A" in Arabic.
  const bloodItems = Object.fromEntries(
    Object.entries(BLOOD_TYPE_LABELS).map(([key, label]) => [key, `\u2066${label}\u2069`]),
  )
  return (
    <div className="grid grid-cols-2 gap-3 rounded-lg border border-dashed border-border p-3">
      <Field className="col-span-2" data-invalid={Boolean(errors.newFullName) || undefined}>
        <FieldLabel htmlFor="new-patient-name">{t('appointments.fullName')}</FieldLabel>
        <Input
          id="new-patient-name"
          value={value.fullName}
          onChange={(e) => onChange('fullName', e.target.value)}
          aria-invalid={Boolean(errors.newFullName) || undefined}
          autoFocus
        />
        <FieldError>{errors.newFullName}</FieldError>
      </Field>
      <Field data-invalid={Boolean(errors.newFileNumber) || undefined}>
        <FieldLabel htmlFor="new-patient-file">{t('appointments.fileNumber')}</FieldLabel>
        <Input
          id="new-patient-file"
          value={value.fileNumber}
          onChange={(e) => onChange('fileNumber', e.target.value)}
          aria-invalid={Boolean(errors.newFileNumber) || undefined}
        />
        <FieldError>{errors.newFileNumber}</FieldError>
      </Field>
      <Field>
        <FieldLabel htmlFor="new-patient-phone">{t('appointments.phone')}</FieldLabel>
        <Input
          id="new-patient-phone"
          type="tel"
          dir="ltr"
          className="rtl:text-right"
          value={value.phone}
          onChange={(e) => onChange('phone', e.target.value)}
        />
      </Field>
      <Field className="col-span-2">
        <FieldLabel htmlFor="new-patient-mother">{t('appointments.motherName')}</FieldLabel>
        <Input
          id="new-patient-mother"
          value={value.motherName}
          onChange={(e) => onChange('motherName', e.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="new-patient-dob">{t('appointments.dateOfBirth')}</FieldLabel>
        <Input
          id="new-patient-dob"
          type="date"
          value={value.dateOfBirth}
          onChange={(e) => onChange('dateOfBirth', e.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="new-patient-blood">{t('appointments.bloodType')}</FieldLabel>
        <Select
          items={bloodItems}
          value={value.bloodType || null}
          onValueChange={(v) =>
            onChange('bloodType', ((v as string | null) ?? '') as BloodType | '')
          }
        >
          <SelectTrigger id="new-patient-blood" className="w-full">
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
    </div>
  )
}
