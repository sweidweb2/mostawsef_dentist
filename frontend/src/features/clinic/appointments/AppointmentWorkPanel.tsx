import { type FormEvent, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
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
import { Input } from '@/components/ui/input'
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
import { addAppointmentWork, type CreateVisitInput } from '@/services/visits'
import { listWorks, type Work } from '@/services/works'

import {
  SidePanelBody,
  SidePanelFooter,
  SidePanelHeader,
  SidePanelStep,
} from '../components/SidePanel'
import { useUnsavedChanges } from '../components/useUnsavedChanges'
import { formatTimestampDay } from '../patients/format'
import { formatPrice } from '../settings/price'
import { useWorkCategories } from '../settings/useWorkCategories'
import { TeethPanelStep, type TeethRequest } from '../teeth/TeethDialog'
import { useWorkCache } from '../works/useWorkCache'
import { emptyItem, type ItemDraft, parseItems, workTitle } from '../works/workItems'
import { WorkItemsField } from '../works/WorkItemsField'

type Mode = 'existing' | 'new'

type FormField = 'workId' | 'items'

type FormValues = { mode: Mode; workId: string }

/** The most one request loads: a patient's works list for the picker (the API's page cap). */
const PATIENT_WORKS_LIMIT = 100

/** Built per language: an existing work must be chosen. */
const formSchema = (t: Translate) =>
  z.object({ mode: z.enum(['existing', 'new']), workId: z.string() }).superRefine((v, ctx) => {
    if (v.mode === 'existing' && !v.workId) {
      ctx.addIssue({
        code: 'custom',
        path: ['workId'],
        message: t('appointments.works.errors.chooseWork'),
      })
    }
  })

type AppointmentWorkPanelProps = {
  appointment: Appointment
  /** Works already in the appointment (left out of the picker). */
  linkedIds: string[]
  /** Back to the appointment (Cancel, back, or once the work is added). */
  onBack: () => void
  /** Closes the whole side panel. */
  onClose: () => void
}

/**
 * "Add work", a step of the appointment's side panel: link one of the patient's works with this
 * appointment's doctor, or create a new one (always for that doctor). Payments are taken in the
 * panel's own Payments section. A row's teeth open as a further step.
 */
export function AppointmentWorkPanel({
  appointment,
  linkedIds,
  onBack,
  onClose,
}: AppointmentWorkPanelProps) {
  const { t, intl, toastError } = useI18n()
  const { categories } = useWorkCategories()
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

  const [values, setValues] = useState<FormValues>({ mode: 'existing', workId: '' })
  const [items, setItems] = useState<ItemDraft[]>(() => [emptyItem()])
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  const [isBusy, setIsBusy] = useState(false)
  const [teethRequest, setTeethRequest] = useState<TeethRequest | null>(null)
  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }))

  // Nothing to pick: start on "New work".
  const hasCandidates = candidates.length > 0
  useEffect(() => {
    if (patientWorks.isSuccess && !hasCandidates) set('mode', 'new')
  }, [patientWorks.isSuccess, hasCandidates])

  const isExisting = values.mode === 'existing'
  // Anything typed or picked (the automatic switch to "New work" is not an edit).
  const isDirty =
    values.workId !== '' ||
    items.length !== 1 ||
    items[0]?.workCategoryId !== '' ||
    (items[0]?.teeth.length ?? 0) > 0
  const unsaved = useUnsavedChanges(isDirty && !isBusy)
  const back = () => (isDirty && unsaved ? unsaved.confirmDiscard(onBack) : onBack())

  async function submit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(formSchema(t), values)
    const parsedItems = isExisting ? null : parseItems(items, t)
    const itemsError = parsedItems && 'error' in parsedItems ? parsedItems.error : undefined
    if (!parsed.success || itemsError) {
      setErrors({ ...(parsed.success ? {} : parsed.fieldErrors), items: itemsError })
      return
    }
    setErrors({})
    const v = parsed.data
    const payment = null
    const input: CreateVisitInput =
      parsedItems && 'items' in parsedItems
        ? { newWork: { items: parsedItems.items }, payment }
        : { workId: v.workId, payment }
    setIsBusy(true)
    try {
      const { work } = await addAppointmentWork(appointment.id, input)
      syncCache(work)
      onBack()
    } catch (error) {
      toastError(error, 'appointments.works.toast.saveFailed')
      setIsBusy(false)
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

  return (
    <>
      <SidePanelStep active={teethRequest === null}>
        <section aria-label={t('appointments.works.add')} className="flex min-h-0 flex-1 flex-col">
          <Form
            onSubmit={(e) => void submit(e)}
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
              <Tabs value={values.mode} onValueChange={(mode) => set('mode', mode as Mode)}>
                <TabsList className="w-full">
                  <TabsTrigger value="existing" disabled={!hasCandidates}>
                    {t('appointments.works.existing')}
                  </TabsTrigger>
                  <TabsTrigger value="new">{t('appointments.works.new')}</TabsTrigger>
                </TabsList>
              </Tabs>
            </SidePanelHeader>
            <SidePanelBody>
              <FieldGroup>
                {isExisting ? (
                  <Field data-invalid={Boolean(errors.workId) || undefined}>
                    <FieldLabel htmlFor="visit-work">{t('appointments.works.work')}</FieldLabel>
                    <Select
                      items={workItems}
                      value={values.workId || null}
                      onValueChange={(v) => set('workId', (v as string | null) ?? '')}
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
                ) : (
                  <>
                    {patientWorks.isSuccess && !hasCandidates ? (
                      <p className="text-sm text-muted-foreground">
                        {t('appointments.works.noOtherWorks')}
                      </p>
                    ) : null}
                    <WorkItemsField
                      id="visit-items"
                      value={items}
                      onChange={setItems}
                      categories={categories}
                      patientId={appointment.patientId}
                      error={errors.items}
                      onPickTeeth={setTeethRequest}
                    />

                    <Field>
                      <FieldLabel htmlFor="visit-doctor">{t('works.doctor')}</FieldLabel>
                      <Input id="visit-doctor" value={appointment.doctor.name} readOnly disabled />
                      <FieldDescription>{t('appointments.works.doctorFixed')}</FieldDescription>
                    </Field>
                  </>
                )}
              </FieldGroup>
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
    </>
  )
}
