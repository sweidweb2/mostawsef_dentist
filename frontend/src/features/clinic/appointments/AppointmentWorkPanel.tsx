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
import { Checkbox } from '@/components/ui/checkbox'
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
import { listWorks, maxPaymentAmount, type Work } from '@/services/works'

import { formatTimestampDay } from '../patients/format'
import { formatPrice, parsePrice } from '../settings/price'
import { useWorkCategories } from '../settings/useWorkCategories'
import { useWorkCache } from '../works/useWorkCache'
import { toDateKey } from './status'

type Mode = 'existing' | 'new'

type FormField = 'workId' | 'workCategoryId' | 'total' | 'amount' | 'paidAt' | 'notes'

type FormValues = Record<FormField, string> & { mode: Mode; withPayment: boolean }

/** The most one request loads: a patient's works list for the picker (the API's page cap). */
const PATIENT_WORKS_LIMIT = 100

type SchemaOptions = { maxPayment: number | null; today: string; money: (n: number) => string }

/** Built per language and per choice: the payment is capped at what the work leaves to pay. */
const formSchema = (t: Translate, { maxPayment, today, money }: SchemaOptions) =>
  z
    .object({
      mode: z.enum(['existing', 'new']),
      withPayment: z.boolean(),
      workId: z.string(),
      workCategoryId: z.string(),
      total: z.string().trim(),
      amount: z.string().trim(),
      paidAt: z.string(),
      notes: z.string().trim().max(500, t('works.payments.errors.notesTooLong')),
    })
    .superRefine((v, ctx) => {
      const fail = (path: FormField, message: string) =>
        ctx.addIssue({ code: 'custom', path: [path], message })
      if (v.mode === 'existing') {
        if (!v.workId) fail('workId', t('appointments.works.errors.chooseWork'))
      } else {
        if (!v.workCategoryId) fail('workCategoryId', t('works.errors.chooseCategory'))
        if (!v.total) fail('total', t('works.errors.totalRequired'))
        else if (parsePrice(v.total) === null) fail('total', t('works.errors.totalFormat'))
      }
      if (!v.withPayment) return
      const amount = parsePrice(v.amount)
      if (!v.amount) fail('amount', t('works.payments.errors.amountRequired'))
      else if (amount === null) fail('amount', t('works.payments.errors.amountFormat'))
      else if (amount <= 0) fail('amount', t('works.payments.errors.amountPositive'))
      else if (maxPayment !== null && amount > maxPayment) {
        fail('amount', t('works.payments.errors.amountTooHigh', { amount: money(maxPayment) }))
      }
      if (!v.paidAt) fail('paidAt', t('works.payments.errors.dateRequired'))
      else if (v.paidAt > today) fail('paidAt', t('works.payments.errors.dateFuture'))
    })

type AppointmentWorkPanelProps = {
  appointment: Appointment
  /** Works already in the appointment (left out of the picker). */
  linkedIds: string[]
  onClose: () => void
}

/**
 * "Add work" beside the appointment form: link one of the patient's works with this appointment's
 * doctor, or create a new one (always for that doctor), optionally taking a payment — one
 * request, saved all together or not at all.
 */
export function AppointmentWorkPanel({
  appointment,
  linkedIds,
  onClose,
}: AppointmentWorkPanelProps) {
  const { t, intl, toastError } = useI18n()
  const { categories } = useWorkCategories()
  const syncCache = useWorkCache()
  const today = toDateKey(new Date())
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

  const [values, setValues] = useState<FormValues>({
    mode: 'existing',
    withPayment: false,
    workId: '',
    workCategoryId: '',
    total: '',
    amount: '',
    // The visit's own day when it already took place; never a future day.
    paidAt: appointment.date < today ? appointment.date : today,
    notes: '',
  })
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  const [isBusy, setIsBusy] = useState(false)
  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }))

  // Nothing to pick: start on "New work".
  const hasCandidates = candidates.length > 0
  useEffect(() => {
    if (patientWorks.isSuccess && !hasCandidates) set('mode', 'new')
  }, [patientWorks.isSuccess, hasCandidates])

  const isExisting = values.mode === 'existing'
  const selected = candidates.find((w) => w.id === values.workId)
  const maxPayment = isExisting
    ? selected
      ? maxPaymentAmount(selected)
      : null
    : parsePrice(values.total)
  const isFullyPaid = isExisting && selected !== undefined && maxPayment === 0

  function pickCategory(id: string) {
    const picked = categories.find((c) => c.id === id)
    setValues((prev) => ({
      ...prev,
      workCategoryId: id,
      // A new work starts at the list price.
      total: picked ? String(picked.price) : prev.total,
    }))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(formSchema(t, { maxPayment, today, money }), values)
    if (!parsed.success) {
      setErrors(parsed.fieldErrors)
      return
    }
    setErrors({})
    const v = parsed.data
    const payment =
      v.withPayment && !isFullyPaid
        ? { amount: parsePrice(v.amount) ?? 0, paidAt: v.paidAt, notes: v.notes || null }
        : null
    const input: CreateVisitInput = isExisting
      ? { workId: v.workId, payment }
      : {
          newWork: {
            workCategoryId: v.workCategoryId,
            total: parsePrice(v.total) ?? 0,
          },
          payment,
        }
    setIsBusy(true)
    try {
      const { work } = await addAppointmentWork(appointment.id, input)
      syncCache(work)
      onClose()
    } catch (error) {
      toastError(error, 'appointments.works.toast.saveFailed')
      setIsBusy(false)
    }
  }

  const workItems = Object.fromEntries(candidates.map((w) => [w.id, workLabel(w)]))
  const categoryItems = Object.fromEntries(categories.map((c) => [c.id, c.name]))
  const category = categories.find((c) => c.id === values.workCategoryId)

  function workLabel(work: Work) {
    const balance =
      work.balance === 'settled'
        ? t('works.balance.settled')
        : `${t(`works.balance.${work.balance}`)} ${money(Math.abs(work.remaining))}`
    return `${work.workCategory.name} · ${formatTimestampDay(work.createdAt, intl)} · ${balance}`
  }

  return (
    <section
      aria-labelledby="appointment-work-title"
      className="flex min-w-0 flex-col gap-4 border-t border-border pt-4 md:border-t-0 md:border-s md:ps-6 md:pt-0"
    >
      {/* No close button of its own: the dialog's X sits in this corner; Cancel closes the panel. */}
      <div className="flex flex-col gap-1 md:pe-8">
        <h3 id="appointment-work-title" className="font-heading text-base font-medium">
          {t('appointments.works.add')}
        </h3>
        <p className="text-sm text-muted-foreground">
          {t('appointments.works.addDescription', {
            name: appointment.patient.fullName,
            doctor: appointment.doctor.name,
          })}
        </p>
      </div>

      <Tabs value={values.mode} onValueChange={(mode) => set('mode', mode as Mode)}>
        <TabsList className="w-full">
          <TabsTrigger value="existing" disabled={!hasCandidates}>
            {t('appointments.works.existing')}
          </TabsTrigger>
          <TabsTrigger value="new">{t('appointments.works.new')}</TabsTrigger>
        </TabsList>
      </Tabs>

      <Form
        onSubmit={(e) => void submit(e)}
        noValidate
        className="gap-4"
        aria-label={t('appointments.works.add')}
      >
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
              <Field data-invalid={Boolean(errors.workCategoryId) || undefined}>
                <FieldLabel htmlFor="visit-category">{t('works.category')}</FieldLabel>
                <Select
                  items={categoryItems}
                  value={values.workCategoryId || null}
                  onValueChange={(v) => pickCategory((v as string | null) ?? '')}
                >
                  <SelectTrigger
                    id="visit-category"
                    className="w-full"
                    aria-invalid={Boolean(errors.workCategoryId) || undefined}
                  >
                    <SelectValue
                      placeholder={
                        categories.length ? t('works.chooseCategory') : t('works.noCategoriesYet')
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError>{errors.workCategoryId}</FieldError>
              </Field>

              <Field>
                <FieldLabel htmlFor="visit-doctor">{t('works.doctor')}</FieldLabel>
                <Input id="visit-doctor" value={appointment.doctor.name} readOnly disabled />
                <FieldDescription>{t('appointments.works.doctorFixed')}</FieldDescription>
              </Field>

              <Field data-invalid={Boolean(errors.total) || undefined}>
                <FieldLabel htmlFor="visit-total">{t('works.totalUsd')}</FieldLabel>
                <Input
                  id="visit-total"
                  inputMode="decimal"
                  dir="ltr"
                  className="rtl:text-right"
                  value={values.total}
                  onChange={(e) => set('total', e.target.value)}
                  aria-invalid={Boolean(errors.total) || undefined}
                />
                {category ? (
                  <FieldDescription>
                    {t('works.listPrice', { price: money(category.price) })}
                  </FieldDescription>
                ) : null}
                <FieldError>{errors.total}</FieldError>
              </Field>
            </>
          )}

          {isFullyPaid ? (
            <p className="text-sm text-muted-foreground">{t('works.payments.fullyPaid')}</p>
          ) : (
            <Field orientation="horizontal">
              <Checkbox
                id="visit-take-payment"
                checked={values.withPayment}
                onCheckedChange={(checked) => set('withPayment', checked === true)}
              />
              <FieldLabel htmlFor="visit-take-payment" className="font-normal">
                {t('appointments.works.takePayment')}
              </FieldLabel>
            </Field>
          )}

          {values.withPayment && !isFullyPaid ? (
            <div className="grid gap-3 rounded-lg border border-dashed border-border p-3 sm:grid-cols-2">
              <Field data-invalid={Boolean(errors.amount) || undefined}>
                <FieldLabel htmlFor="visit-amount">{t('works.payments.amount')}</FieldLabel>
                <Input
                  id="visit-amount"
                  inputMode="decimal"
                  dir="ltr"
                  className="rtl:text-right"
                  value={values.amount}
                  onChange={(e) => set('amount', e.target.value)}
                  aria-invalid={Boolean(errors.amount) || undefined}
                />
                {maxPayment !== null ? (
                  <FieldDescription>
                    {t('works.payments.upTo', { amount: money(maxPayment) })}
                  </FieldDescription>
                ) : null}
                <FieldError>{errors.amount}</FieldError>
              </Field>
              <Field data-invalid={Boolean(errors.paidAt) || undefined}>
                <FieldLabel htmlFor="visit-paid-at">{t('works.payments.date')}</FieldLabel>
                <Input
                  id="visit-paid-at"
                  type="date"
                  max={today}
                  value={values.paidAt}
                  onChange={(e) => set('paidAt', e.target.value)}
                  aria-invalid={Boolean(errors.paidAt) || undefined}
                />
                <FieldError>{errors.paidAt}</FieldError>
              </Field>
              <Field className="sm:col-span-2" data-invalid={Boolean(errors.notes) || undefined}>
                <FieldLabel htmlFor="visit-notes">{t('works.payments.notes')}</FieldLabel>
                <Input
                  id="visit-notes"
                  dir="auto"
                  maxLength={500}
                  value={values.notes}
                  onChange={(e) => set('notes', e.target.value)}
                  aria-invalid={Boolean(errors.notes) || undefined}
                />
                <FieldError>{errors.notes}</FieldError>
              </Field>
            </div>
          ) : null}
        </FieldGroup>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={isBusy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={isBusy}>
            {t('appointments.works.add')}
          </Button>
        </div>
      </Form>
    </section>
  )
}
