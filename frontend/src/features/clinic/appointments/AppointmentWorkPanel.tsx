import { type FormEvent, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { Field, FieldError, FieldGroup, FieldLabel, Form } from '@/components/forms'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { type Translate, useI18n } from '@/i18n'
import { type FieldErrors, parseForm } from '@/lib/form'
import { queryKeys } from '@/lib/query'
import type { Appointment } from '@/services/appointments'
import { addAppointmentWork } from '@/services/visits'
import { listWorks, type Work } from '@/services/works'

import { ConfirmDialog } from '../components/ConfirmDialog'
import {
  SidePanelBody,
  SidePanelFooter,
  SidePanelHeader,
  SidePanelStep,
} from '../components/SidePanel'
import { useUnsavedChanges } from '../components/useUnsavedChanges'
import { formatTimestampDay } from '../patients/format'
import { formatPrice } from '../settings/price'
import { TeethPanelStep, type TeethRequest } from '../teeth/TeethDialog'
import { useWorkCache } from '../works/useWorkCache'
import { useWorkForm } from '../works/useWorkForm'
import { workTitle } from '../works/workItems'

type Mode = 'existing' | 'new'

/** The most one request loads: a patient's works list for the picker (the API's page cap). */
const PATIENT_WORKS_LIMIT = 100

/** Built per language: an existing work must be chosen. */
const linkSchema = (t: Translate) =>
  z.object({ workId: z.string().min(1, t('appointments.works.errors.chooseWork')) })

type AppointmentWorkPanelProps = {
  appointment: Appointment
  /** Works already in the appointment (left out of the picker). */
  linkedIds: string[]
  /** The visit already has its own work: a new one is a separate bill, asked for on purpose. */
  hasOwnWork: boolean
  /** The open appointment's works list (patched by the caller, left out of the reload). */
  listKey: readonly unknown[]
  /** A work was linked (`createdHere` false) or created here (true). */
  onAdded: (work: Work, createdHere: boolean) => void
  /** Back to the appointment (Cancel, back, or once the work is added). */
  onBack: () => void
  /** Closes the whole side panel. */
  onClose: () => void
}

/**
 * "Add work", a step of the appointment's side panel: link one of the patient's works with this
 * appointment's doctor, or create one (always for that doctor, its items done on the
 * appointment's day). Once the visit has its own work, creating another is a "Separate work",
 * confirmed first. Payments are taken in the panel's own Payments section.
 */
export function AppointmentWorkPanel({
  appointment,
  linkedIds,
  hasOwnWork,
  listKey,
  onAdded,
  onBack,
  onClose,
}: AppointmentWorkPanelProps) {
  const { t, intl, toastError } = useI18n()
  const syncCache = useWorkCache()
  const money = (n: number) => formatPrice(n, intl)

  // Only works the appointment's doctor does for this patient.
  const params = {
    page: 1,
    limit: PATIENT_WORKS_LIMIT,
    patientId: appointment.patientId,
    doctorId: appointment.doctorId,
  }
  const patientWorks = useQuery({
    queryKey: queryKeys.works.list(params),
    queryFn: ({ signal }) => listWorks(params, signal),
  })
  const candidates = (patientWorks.data?.data ?? []).filter((w) => !linkedIds.includes(w.id))

  const [mode, setMode] = useState<Mode>('existing')
  const [workId, setWorkId] = useState('')
  const [errors, setErrors] = useState<FieldErrors<'workId'>>({})
  const [isLinking, setIsLinking] = useState(false)
  const [teethRequest, setTeethRequest] = useState<TeethRequest | null>(null)
  /** "Separate work" was picked and waits for the confirmation. */
  const [askSeparate, setAskSeparate] = useState(false)

  const created = useWorkForm({
    target: { kind: 'create' },
    fixed: {
      patient: { ...appointment.patient, phone: null },
      doctor: appointment.doctor,
    },
    save: async (input) =>
      (
        await addAppointmentWork(appointment.id, {
          newWork: { items: input.items },
          separate: hasOwnWork,
        })
      ).work,
    onSaved: (work) => {
      onAdded(work, true)
      syncCache(work, undefined, listKey)
      onBack()
    },
    idPrefix: 'visit',
    onPickTeeth: setTeethRequest,
    resetKey: appointment.id,
  })

  // Nothing to pick and no work of the visit yet: start on "New work".
  const hasCandidates = candidates.length > 0
  useEffect(() => {
    if (patientWorks.isSuccess && !hasCandidates && !hasOwnWork) setMode('new')
  }, [patientWorks.isSuccess, hasCandidates, hasOwnWork])

  const isExisting = mode === 'existing'
  const isBusy = isLinking || created.isBusy
  const isDirty = workId !== '' || (!isExisting && created.isDirty)
  const unsaved = useUnsavedChanges(isDirty && !isBusy)
  const back = () => (isDirty && unsaved ? unsaved.confirmDiscard(onBack) : onBack())

  function pickMode(next: Mode) {
    // A second work of the visit is a separate bill: asked first.
    if (next === 'new' && hasOwnWork) setAskSeparate(true)
    else setMode(next)
  }

  async function link(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(linkSchema(t), { workId })
    if (!parsed.success) {
      setErrors(parsed.fieldErrors)
      return
    }
    setErrors({})
    setIsLinking(true)
    try {
      const { work } = await addAppointmentWork(appointment.id, { workId: parsed.data.workId })
      onAdded(work, false)
      syncCache(work, undefined, listKey)
      onBack()
    } catch (error) {
      toastError(error, 'appointments.works.toast.saveFailed')
      setIsLinking(false)
    }
  }

  const workItems = Object.fromEntries(candidates.map((w) => [w.id, workLabel(w)]))

  function workLabel(work: Work) {
    const balance =
      work.balance === 'settled'
        ? t('works.balance.settled')
        : `${t(`works.balance.${work.balance}`)} ${money(Math.abs(work.remaining))}`
    return `${workTitle(work)} · ${formatTimestampDay(work.createdAt, intl)} · ${balance}`
  }

  const newLabel = hasOwnWork ? t('appointments.works.separate') : t('appointments.works.new')

  return (
    <>
      <SidePanelStep active={teethRequest === null}>
        <section aria-label={t('appointments.works.add')} className="flex min-h-0 flex-1 flex-col">
          <Form
            onSubmit={(e) => (isExisting ? void link(e) : created.submit(e))}
            noValidate
            className="min-h-0 flex-1 gap-0"
            aria-label={t('appointments.works.add')}
          >
            <SidePanelHeader
              title={t('appointments.works.add')}
              description={t('appointments.works.addDescription', {
                name: appointment.patient.fullName,
                doctor: appointment.doctor.name,
              })}
              onBack={back}
              onClose={onClose}
            >
              <Tabs value={mode} onValueChange={(next) => pickMode(next as Mode)}>
                <TabsList className="w-full">
                  <TabsTrigger value="existing" disabled={!hasCandidates}>
                    {t('appointments.works.existing')}
                  </TabsTrigger>
                  <TabsTrigger value="new">{newLabel}</TabsTrigger>
                </TabsList>
              </Tabs>
            </SidePanelHeader>
            <SidePanelBody>
              {isExisting ? (
                <FieldGroup>
                  <Field data-invalid={Boolean(errors.workId) || undefined}>
                    <FieldLabel htmlFor="visit-work">{t('appointments.works.work')}</FieldLabel>
                    <Select
                      items={workItems}
                      value={workId || null}
                      onValueChange={(v) => setWorkId((v as string | null) ?? '')}
                    >
                      <SelectTrigger
                        id="visit-work"
                        className="w-full"
                        aria-invalid={Boolean(errors.workId) || undefined}
                      >
                        <SelectValue
                          placeholder={
                            patientWorks.isPending
                              ? t('common.loading')
                              : t('appointments.works.chooseWork')
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {candidates.map((w) => (
                          <SelectItem key={w.id} value={w.id}>
                            {workLabel(w)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FieldError>{errors.workId}</FieldError>
                  </Field>
                  {patientWorks.isSuccess && !hasCandidates ? (
                    <p className="text-sm text-muted-foreground">
                      {t('appointments.works.noOtherWorks')}
                    </p>
                  ) : null}
                </FieldGroup>
              ) : (
                <>
                  {patientWorks.isSuccess && !hasCandidates && !hasOwnWork ? (
                    <p className="text-sm text-muted-foreground">
                      {t('appointments.works.noOtherWorks')}
                    </p>
                  ) : null}
                  {created.fields}
                </>
              )}
            </SidePanelBody>
            <SidePanelFooter>
              <span />
              <div className="flex gap-2">
                <Button type="button" variant="outline" disabled={isBusy} onClick={back}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" disabled={isBusy}>
                  {t('appointments.works.add')}
                </Button>
              </div>
            </SidePanelFooter>
          </Form>
        </section>
      </SidePanelStep>
      {teethRequest ? (
        <SidePanelStep>
          <TeethPanelStep
            request={teethRequest}
            onBack={() => setTeethRequest(null)}
            onClose={onClose}
          />
        </SidePanelStep>
      ) : null}
      <ConfirmDialog
        open={askSeparate}
        title={t('appointments.works.separateConfirm.title')}
        description={t('appointments.works.separateConfirm.description')}
        confirmLabel={t('appointments.works.separateConfirm.confirm')}
        onConfirm={() => {
          setAskSeparate(false)
          setMode('new')
        }}
        onCancel={() => setAskSeparate(false)}
      />
    </>
  )
}
