import {
  type CSSProperties,
  type FormEvent,
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { CalendarClock, ClipboardList, HandCoins, Search, User, UserPlus } from 'lucide-react'
import { z } from 'zod'

import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Form,
} from '@/components/forms'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
  DoctorOption,
  NewPatientInput,
  PatientOption,
} from '@/services/appointments'
import { listAppointmentWorks } from '@/services/visits'
import { listWorks, type Work } from '@/services/works'

import { FormActions } from '../components/FormDialogFooter'
import {
  SidePanelBody,
  SidePanelFooter,
  SidePanelHeader,
  type SidePanelNavItem,
  SidePanelSection,
  SidePanelSectionNav,
  SidePanelStep,
} from '../components/SidePanel'
import { useUnsavedChanges } from '../components/useUnsavedChanges'
import { PatientFields } from '../patients/PatientFields'
import {
  EMPTY_PATIENT_FIELDS,
  isBirthDateValid,
  type PatientFieldsState,
  toPatientInput,
} from '../patients/patientForm'
import { AppointmentPayments, AppointmentPaymentStep } from './AppointmentPayments'
import { AppointmentWorkPanel } from './AppointmentWorkPanel'
import { AppointmentWorks } from './AppointmentWorks'
import { PatientInfoFields } from './PatientInfoFields'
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

type NewPatientState = PatientFieldsState
const EMPTY_NEW_PATIENT = EMPTY_PATIENT_FIELDS

type Slot = { date: string; startTime: string; endTime: string }

/** The form's sections, one shown at a time (picked in the panel's icon bar). */
type Section = 'patient' | 'schedule' | 'works' | 'payments'
const sectionId = (section: Section) => `appointment-section-${section}`

export type AppointmentFormState =
  | (Slot & {
      mode: 'create'
      /** Chosen in advance (scheduling from a patient's row); still changeable. */
      patient?: PatientOption
      /** Chosen in advance (the calendar shows one doctor; `lockDoctor` keeps it). */
      doctorId?: string
    })
  | { mode: 'edit'; appointment: CalendarAppointment }

type FormState = Slot & {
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
    .refine((v) => v.patientMode === 'existing' || isBirthDateValid(v.newPatient.dateOfBirth), {
      message: t('appointments.errors.birthDateFuture'),
      path: ['newDateOfBirth'],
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
  | 'newDateOfBirth'
  | 'doctorId'
  | 'status'
  | 'notes'

const orNull = (v: string) => (v.trim() ? v.trim() : null)

/** A status the slot allows: a stored one that no longer fits falls back to the automatic one. */
function fittingStatus(slot: Slot, status: AppointmentStatus, previous: AppointmentStatus | null) {
  const now = new Date()
  return allowedStatuses(slot, now).includes(status) ? status : statusForSlot(slot, previous, now)
}

function initialState(state: AppointmentFormState): FormState {
  if (state.mode === 'edit') {
    const a = state.appointment
    const slot = { date: a.date, startTime: a.startTime, endTime: a.endTime }
    return {
      ...slot,
      patientMode: 'existing',
      patient: { ...a.patient, phone: null },
      newPatient: EMPTY_NEW_PATIENT,
      doctorId: a.doctorId,
      status: fittingStatus(slot, a.status, a.status),
      notes: a.notes ?? '',
    }
  }
  const slot = { date: state.date, startTime: state.startTime, endTime: state.endTime }
  return {
    ...slot,
    patientMode: 'existing',
    patient: state.patient ?? null,
    newPatient: EMPTY_NEW_PATIENT,
    doctorId: state.doctorId ?? '',
    status: statusForSlot(slot, null, new Date()),
    notes: '',
  }
}

/** What the user can change, in one comparable string (unsaved edits = it differs). */
const snapshotOf = (f: FormState) =>
  JSON.stringify([
    f.date,
    f.startTime,
    f.endTime,
    f.patientMode,
    f.patient?.id ?? null,
    f.patientMode === 'new' ? f.newPatient : null,
    f.doctorId,
    f.status,
    f.notes.trim(),
  ])

/** The sections holding a field that failed validation. */
function invalidSections(errors: FieldErrors<FormField>): Set<Section> {
  const has = (...keys: FormField[]) => keys.some((key) => Boolean(errors[key]))
  const invalid = new Set<Section>()
  if (has('patient', 'newFullName', 'newFileNumber', 'newDateOfBirth')) invalid.add('patient')
  if (has('doctorId', 'date', 'startTime', 'endTime', 'notes')) invalid.add('schedule')
  return invalid
}

type AppointmentFormProps = {
  state: AppointmentFormState
  doctors: DoctorOption[]
  /** X, Escape: closes the side panel (the page asks first about unsaved edits). */
  onClose: () => void
  /** Cancel of a new appointment: closes without asking (the user chose to drop it). */
  onCancel: () => void
  onSubmit: (values: AppointmentFormValues) => void
  onDelete: (id: string) => void
  /** The date / times as typed, so switching to free time keeps them. */
  onSlotChange?: (slot: Slot) => void
  /** Under the title, e.g. the appointment / free time switch of a new entry. */
  headerExtra?: ReactNode
  /** The doctor can't be changed (the calendar shows one doctor: its appointments are theirs). */
  lockDoctor?: boolean
}

/** Typing in the form re-renders it; the works list and the add-work step skip it. */
const MemoAppointmentWorks = memo(AppointmentWorks)
const MemoAppointmentWorkPanel = memo(AppointmentWorkPanel)
const MemoAppointmentPayments = memo(AppointmentPayments)

/** The patient's owing works loaded at once (more are counted, paid from the patient's page). */
const DUE_WORKS_LIMIT = 50

/**
 * Create / view-and-edit / delete an appointment in the calendar's side panel. A saved
 * appointment's fields read like text and are edited in place; saving keeps the panel open on it.
 * Saves are optimistic. The page mounts one per appointment (keyed), so switching starts afresh.
 */
export function AppointmentForm({
  state,
  doctors: activeDoctors,
  onClose,
  onCancel,
  onSubmit,
  onDelete,
  onSlotChange,
  headerExtra,
  lockDoctor = false,
}: AppointmentFormProps) {
  const { t, formatDate } = useI18n()
  const appointment = state.mode === 'edit' ? state.appointment : null
  // The choices are the active doctors; an edited appointment keeps its own (maybe inactive) one.
  const ownDoctor = appointment?.doctor ?? null
  const doctors = useMemo(
    () =>
      ownDoctor && !activeDoctors.some((d) => d.id === ownDoctor.id)
        ? [...activeDoctors, ownDoctor]
        : activeDoctors,
    [activeDoctors, ownDoctor],
  )

  /** The saved values the form started from (unsaved edits = the form differs from it). */
  const [baseline, setBaseline] = useState<FormState>(() => initialState(state))
  const [form, setForm] = useState<FormState>(baseline)
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  const [isAddingWork, setIsAddingWork] = useState(false)
  /** The work whose payment step is open. */
  const [payingWork, setPayingWork] = useState<Work | null>(null)
  /** The section shown: the patient first (the slot came from the calendar). */
  const [section, setSection] = useState<Section>('patient')
  /** Just submitted: the next copy of the appointment (optimistic, then the server's) is shown. */
  const [justSaved, setJustSaved] = useState(false)
  const isDirty = snapshotOf(form) !== snapshotOf(baseline)

  // The appointment changed under the form (saved, dragged on the calendar, reloaded): show the
  // new copy, unless the user is in the middle of editing it.
  const [syncedWith, setSyncedWith] = useState(appointment)
  if (appointment && appointment !== syncedWith) {
    setSyncedWith(appointment)
    const next = initialState({ mode: 'edit', appointment })
    setBaseline(next)
    if (justSaved || !isDirty) {
      setForm(next)
      setErrors({})
    }
    setJustSaved(false)
  }

  useUnsavedChanges(isDirty)

  // Works of a saved appointment (the page only edits appointments the server has given an id).
  const visits = useQuery({
    queryKey: queryKeys.visits.list(appointment?.id ?? ''),
    queryFn: ({ signal }) => listAppointmentWorks(appointment!.id, signal),
    enabled: appointment !== null,
  })
  const linkedWorks = useMemo(() => visits.data?.works ?? [], [visits.data])
  const linkedIds = useMemo(() => linkedWorks.map((w) => w.id), [linkedWorks])
  const openWorkPanel = useCallback(() => setIsAddingWork(true), [])
  const closeWorkPanel = useCallback(() => setIsAddingWork(false), [])
  // Linked works belong to this patient and doctor: changing either waits until they're removed.
  const hasWorks = linkedWorks.length > 0

  // The patient's works with money left to pay (any doctor): the Payments section. Any payment or
  // work write reloads it (useWorkCache), so a fully paid patient locks the section's icon.
  const dueParams = {
    page: 1,
    limit: DUE_WORKS_LIMIT,
    patientId: appointment?.patientId ?? '',
    balance: 'due' as const,
  }
  const dueWorks = useQuery({
    queryKey: queryKeys.works.list(dueParams),
    queryFn: ({ signal }) => listWorks(dueParams, signal),
    enabled: appointment !== null,
  })
  const owingWorks = useMemo(() => dueWorks.data?.data ?? [], [dueWorks.data])
  const moreOwing = Math.max(0, (dueWorks.data?.meta.total ?? 0) - owingWorks.length)
  const nothingDue = dueWorks.isSuccess && owingWorks.length === 0
  const openPayment = useCallback((work: Work) => setPayingWork(work), [])
  const closePayment = useCallback(() => setPayingWork(null), [])

  const statusOptions = useMemo(
    () => (form.date && form.endTime ? allowedStatuses(form, new Date()) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recompute when the slot changes
    [form.date, form.startTime, form.endTime],
  )

  // Moving the time keeps the status valid: an unavailable choice falls back to the automatic one.
  useEffect(() => {
    if (statusOptions.length === 0 || statusOptions.includes(form.status)) return
    setForm({ ...form, status: statusForSlot(form, appointment?.status ?? null, new Date()) })
  }, [form, statusOptions, appointment])

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    if (key === 'date' || key === 'startTime' || key === 'endTime') {
      onSlotChange?.({
        date: form.date,
        startTime: form.startTime,
        endTime: form.endTime,
        [key]: value,
      })
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(formSchema(t), form)
    if (!parsed.success) {
      setErrors(parsed.fieldErrors)
      // Show the first section with a mistake.
      const invalid = invalidSections(parsed.fieldErrors)
      if (!invalid.has(section))
        setSection((['patient', 'schedule'] as const).find((s) => invalid.has(s)) ?? section)
      return
    }
    const doctor = doctors.find((d) => d.id === form.doctorId)
    if (!doctor) {
      setErrors({ doctorId: t('appointments.errors.chooseDoctor') })
      setSection('schedule')
      return
    }
    setErrors({})
    const common = {
      date: form.date,
      startTime: form.startTime,
      endTime: form.endTime,
      doctor,
      status: form.status,
      notes: orNull(form.notes),
    }
    setJustSaved(true)
    if (form.patientMode === 'new') {
      onSubmit({ ...common, patient: null, newPatient: toPatientInput(form.newPatient) })
    } else if (form.patient) {
      onSubmit({ ...common, patient: form.patient, newPatient: null })
    }
  }

  /** Cancel: a new appointment is dropped; a saved one gets its saved values back. */
  function cancel() {
    if (!appointment) {
      onCancel()
      return
    }
    setForm(baseline)
    setErrors({})
  }

  const isEdit = appointment !== null
  const isNewPatient = form.patientMode === 'new'
  const patientToggleLabel = isNewPatient
    ? t('appointments.pickExistingPatient')
    : t('appointments.addNewPatient')
  const setNew = <K extends keyof NewPatientState>(key: K, value: NewPatientState[K]) =>
    setForm((prev) => ({ ...prev, newPatient: { ...prev.newPatient, [key]: value } }))
  const doctorItems = Object.fromEntries(doctors.map((d) => [d.id, d.name]))

  const invalid = invalidSections(errors)
  const sections: Omit<SidePanelNavItem<Section>, 'panelId'>[] = [
    { id: 'patient', label: t('appointments.sections.patient'), icon: User },
    { id: 'schedule', label: t('appointments.sections.schedule'), icon: CalendarClock },
    // Works are linked to a saved appointment only.
    ...(appointment
      ? [{ id: 'works' as const, label: t('appointments.works.title'), icon: ClipboardList }]
      : []),
    // Payments of the patient: locked while loading and when nothing is left to pay (a section
    // already open stays, showing that nothing is due).
    ...(appointment
      ? [
          {
            id: 'payments' as const,
            label: t('appointments.payments.title'),
            icon: HandCoins,
            disabled: section !== 'payments' && (nothingDue || !dueWorks.isSuccess),
            disabledHint: nothingDue ? t('appointments.payments.none') : undefined,
          },
        ]
      : []),
  ]
  const navItems = sections.map((item) => ({
    ...item,
    panelId: sectionId(item.id),
    invalid: invalid.has(item.id),
  }))

  const header = appointment ? (
    <SidePanelHeader
      title={appointment.patient.fullName}
      badge={
        <Badge variant="outline" data-testid="appointment-status-badge">
          <span
            className="size-2 rounded-full"
            style={{ backgroundColor: STATUS_META[appointment.status].color }}
            aria-hidden
          />
          {t(`appointmentStatus.${appointment.status}`)}
        </Badge>
      }
      description={t('appointments.summary', {
        date: formatDate(new Date(`${appointment.date}T00:00`), {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }),
        start: appointment.startTime,
        end: appointment.endTime,
        doctor: appointment.doctor.name,
      })}
      onClose={onClose}
    >
      {headerExtra}
    </SidePanelHeader>
  ) : (
    <SidePanelHeader
      title={t('appointments.newAppointment')}
      description={t('appointments.createDescription')}
      onClose={onClose}
    >
      {headerExtra}
    </SidePanelHeader>
  )

  return (
    <>
      <SidePanelStep active={!isAddingWork && payingWork === null}>
        {/* The form, and the section icons along the panel's outer (right) edge in both languages. */}
        <div className="flex min-h-0 flex-1 rtl:flex-row-reverse">
          <Form
            onSubmit={submit}
            noValidate
            className="min-h-0 min-w-0 flex-1 gap-0"
            aria-label={
              isEdit ? t('appointments.editAppointment') : t('appointments.newAppointment')
            }
          >
            {header}
            <SidePanelBody className={isEdit ? 'inline-fields' : undefined}>
              <SidePanelSection
                id={sectionId('patient')}
                active={section === 'patient'}
                title={t('appointments.sections.patient')}
              >
                <Field data-invalid={Boolean(errors.patient) || undefined}>
                  {/* The section says "Patient"; the label is visible when it says "New patient". */}
                  <FieldLabel
                    htmlFor={isNewPatient ? 'new-patient-name' : 'appointment-patient'}
                    className={isNewPatient ? undefined : 'sr-only'}
                  >
                    {isNewPatient ? t('appointments.newPatient') : t('appointments.patient')}
                  </FieldLabel>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      {isNewPatient ? (
                        <div className="grid grid-cols-2 gap-3 rounded-lg border border-dashed border-border p-3">
                          <PatientFields
                            idPrefix="new-patient"
                            value={form.newPatient}
                            onChange={setNew}
                            errors={{
                              fullName: errors.newFullName,
                              fileNumber: errors.newFileNumber,
                              dateOfBirth: errors.newDateOfBirth,
                            }}
                            autoFocus
                          />
                        </div>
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
                {/* The chosen patient's own details, editable in place with their own Save. */}
                {!isNewPatient && form.patient ? (
                  <PatientInfoFields key={form.patient.id} patientId={form.patient.id} />
                ) : null}
              </SidePanelSection>

              <SidePanelSection
                id={sectionId('schedule')}
                active={section === 'schedule'}
                title={t('appointments.sections.schedule')}
              >
                <FieldGroup className="gap-4">
                  <Field data-invalid={Boolean(errors.doctorId) || undefined}>
                    <FieldLabel htmlFor="appointment-doctor">{t('appointments.doctor')}</FieldLabel>
                    <Select
                      items={doctorItems}
                      value={form.doctorId || null}
                      onValueChange={(v) => set('doctorId', (v as string | null) ?? '')}
                      disabled={lockDoctor || hasWorks}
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

                  <div className="grid grid-cols-2 gap-3">
                    <Field className="col-span-2" data-invalid={Boolean(errors.date) || undefined}>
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
                    <span id="appointment-status-label" className="text-sm font-medium">
                      {t('appointments.status')}
                    </span>
                    {/* One coloured card per status this time allows; a click picks it. */}
                    <RadioGroup
                      id="appointment-status"
                      aria-labelledby="appointment-status-label"
                      value={form.status}
                      onValueChange={(v) => set('status', v as AppointmentStatus)}
                      className="grid gap-2"
                      style={{
                        gridTemplateColumns: `repeat(${Math.max(statusOptions.length, 1)}, minmax(0, 1fr))`,
                      }}
                    >
                      {statusOptions.map((s) => (
                        <Radio.Root
                          key={s}
                          value={s}
                          data-status={s}
                          style={{ '--status': STATUS_META[s].color } as CSSProperties}
                          className={cn(
                            'flex min-w-0 flex-col items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-2.5 text-xs font-medium text-muted-foreground transition-colors outline-none',
                            'hover:border-[var(--status)] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
                            'data-checked:border-[var(--status)] data-checked:bg-[color-mix(in_srgb,var(--status)_14%,transparent)] data-checked:text-foreground data-checked:ring-1 data-checked:ring-[var(--status)]',
                          )}
                        >
                          <span aria-hidden className="size-2.5 rounded-full bg-[var(--status)]" />
                          <span className="truncate">{t(`appointmentStatus.${s}`)}</span>
                        </Radio.Root>
                      ))}
                    </RadioGroup>
                  </Field>

                  <Field data-invalid={Boolean(errors.notes) || undefined}>
                    <FieldLabel htmlFor="appointment-notes">{t('appointments.notes')}</FieldLabel>
                    <Textarea
                      id="appointment-notes"
                      rows={3}
                      dir="auto"
                      value={form.notes}
                      onChange={(e) => set('notes', e.target.value)}
                    />
                    <FieldError>{errors.notes}</FieldError>
                  </Field>
                </FieldGroup>
              </SidePanelSection>

              {appointment ? (
                <MemoAppointmentWorks
                  appointment={appointment}
                  works={linkedWorks}
                  isLoading={visits.isPending}
                  isAdding={isAddingWork}
                  onAdd={openWorkPanel}
                  active={section === 'works'}
                  panelId={sectionId('works')}
                />
              ) : null}
              {appointment ? (
                <MemoAppointmentPayments
                  works={owingWorks}
                  more={moreOwing}
                  isLoading={dueWorks.isPending}
                  active={section === 'payments'}
                  panelId={sectionId('payments')}
                  onRecord={openPayment}
                />
              ) : null}
            </SidePanelBody>
            <SidePanelFooter>
              <FormActions
                isEdit={isEdit}
                onDelete={appointment ? () => onDelete(appointment.id) : undefined}
                onCancel={cancel}
                cancelDisabled={isEdit && !isDirty}
              />
            </SidePanelFooter>
          </Form>
          <SidePanelSectionNav
            label={t('appointments.rail.sectionsNav')}
            items={navItems}
            value={section}
            onChange={setSection}
          />
        </div>
      </SidePanelStep>

      {appointment && isAddingWork ? (
        <SidePanelStep>
          <MemoAppointmentWorkPanel
            appointment={appointment}
            linkedIds={linkedIds}
            onBack={closeWorkPanel}
            onClose={onClose}
          />
        </SidePanelStep>
      ) : null}
      {appointment && payingWork ? (
        <SidePanelStep>
          <AppointmentPaymentStep work={payingWork} onBack={closePayment} onClose={onClose} />
        </SidePanelStep>
      ) : null}
    </>
  )
}
