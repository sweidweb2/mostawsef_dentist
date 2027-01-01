import { type FormEvent, useState } from 'react'
import type { QueryKey } from '@tanstack/react-query'
import { z } from 'zod'

import { Field, FieldDescription, FieldError, FieldLabel, Form } from '@/components/forms'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { type Translate, useI18n } from '@/i18n'
import { type FieldErrors, parseForm } from '@/lib/form'
import {
  createPayment,
  maxPaymentAmount,
  maxRefundAmount,
  type Payment,
  type PaymentType,
  updatePayment,
  type Work,
} from '@/services/works'

import { toDateKey } from '../appointments/status'
import { formatPrice, parsePrice } from '../settings/price'
import { useWorkCache } from './useWorkCache'

type FormField = 'amount' | 'paidAt' | 'notes'

/** Built per language and per work: the most a payment may be is what is left to pay. */
const formSchema = (t: Translate, max: number, today: string, money: (n: number) => string) =>
  z.object({
    amount: z
      .string()
      .trim()
      .min(1, t('works.payments.errors.amountRequired'))
      .refine((v) => parsePrice(v) !== null, t('works.payments.errors.amountFormat'))
      .refine((v) => (parsePrice(v) ?? 0) > 0, t('works.payments.errors.amountPositive'))
      .refine(
        (v) => (parsePrice(v) ?? 0) <= max,
        t('works.payments.errors.amountTooHigh', { amount: money(max) }),
      ),
    paidAt: z
      .string()
      .min(1, t('works.payments.errors.dateRequired'))
      .refine((v) => v <= today, t('works.payments.errors.dateFuture')),
    notes: z.string().trim().max(500, t('works.payments.errors.notesTooLong')),
  })

type PaymentFormProps = {
  work: Work
  /** The payment/refund being edited; absent = a new one of `type`. */
  payment?: Payment
  /** Kind of a new row (default: a payment). An edited row keeps its own type. */
  type?: PaymentType
  /** After the server accepted the write: the work with its new totals. */
  onDone?: (work: Work) => void
  onCancel?: () => void
  /** A list the caller updates itself from `onDone` (left out of the reload). */
  patchedKey?: QueryKey
}

/**
 * Add or edit one payment or refund of a work. A payment is capped at what is left to pay, a
 * refund at what was paid above the total. The server checks the same limits again.
 */
export function PaymentForm({
  work,
  payment,
  type = 'PAYMENT',
  onDone,
  onCancel,
  patchedKey,
}: PaymentFormProps) {
  const { t, intl, toastError } = useI18n()
  const syncCache = useWorkCache()
  const today = toDateKey(new Date())
  const kind = payment?.type ?? type
  const isRefund = kind === 'REFUND'
  const max = isRefund
    ? maxRefundAmount(work, payment?.amount ?? 0)
    : maxPaymentAmount(work, payment?.amount ?? 0)

  // A new refund starts at the full amount owed back — the usual case.
  const [amount, setAmount] = useState(
    payment ? String(payment.amount) : isRefund && max > 0 ? String(max) : '',
  )
  const [paidAt, setPaidAt] = useState(payment?.paidAt ?? today)
  const [notes, setNotes] = useState(payment?.notes ?? '')
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  const [isBusy, setIsBusy] = useState(false)

  const idPrefix = payment ? `payment-${payment.id}` : `${kind.toLowerCase()}-new`
  const money = (n: number) => formatPrice(n, intl)
  const title = isRefund
    ? payment
      ? t('works.payments.editRefund')
      : t('works.payments.addRefund')
    : payment
      ? t('works.payments.edit')
      : t('works.payments.add')

  async function submit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(formSchema(t, max, today, money), { amount, paidAt, notes })
    if (!parsed.success) {
      setErrors(parsed.fieldErrors)
      return
    }
    setErrors({})
    setIsBusy(true)
    const input = {
      amount: parsePrice(parsed.data.amount) ?? 0,
      paidAt: parsed.data.paidAt,
      notes: parsed.data.notes || null,
    }
    try {
      const result = payment
        ? await updatePayment(work.id, payment.id, input)
        : await createPayment(work.id, { ...input, type: kind })
      syncCache(result.work, undefined, patchedKey)
      if (!payment) {
        setAmount('')
        setNotes('')
        setPaidAt(today)
      }
      onDone?.(result.work)
    } catch (error) {
      toastError(error, 'works.payments.toast.saveFailed')
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <Form onSubmit={(e) => void submit(e)} noValidate aria-label={title} className="gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field data-invalid={Boolean(errors.amount) || undefined}>
          <FieldLabel htmlFor={`${idPrefix}-amount`}>
            {isRefund ? t('works.payments.refundAmount') : t('works.payments.amount')}
          </FieldLabel>
          <Input
            id={`${idPrefix}-amount`}
            inputMode="decimal"
            dir="ltr"
            className="rtl:text-right"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={Boolean(errors.amount) || undefined}
          />
          <FieldDescription>{t('works.payments.upTo', { amount: money(max) })}</FieldDescription>
          <FieldError>{errors.amount}</FieldError>
        </Field>
        <Field data-invalid={Boolean(errors.paidAt) || undefined}>
          <FieldLabel htmlFor={`${idPrefix}-date`}>{t('works.payments.date')}</FieldLabel>
          <Input
            id={`${idPrefix}-date`}
            type="date"
            max={today}
            value={paidAt}
            onChange={(e) => setPaidAt(e.target.value)}
            aria-invalid={Boolean(errors.paidAt) || undefined}
          />
          <FieldError>{errors.paidAt}</FieldError>
        </Field>
      </div>
      <Field data-invalid={Boolean(errors.notes) || undefined}>
        <FieldLabel htmlFor={`${idPrefix}-notes`}>{t('works.payments.notes')}</FieldLabel>
        <Input
          id={`${idPrefix}-notes`}
          dir="auto"
          value={notes}
          maxLength={500}
          onChange={(e) => setNotes(e.target.value)}
          aria-invalid={Boolean(errors.notes) || undefined}
        />
        <FieldError>{errors.notes}</FieldError>
      </Field>
      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="outline" disabled={isBusy} onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        ) : null}
        <Button type="submit" disabled={isBusy}>
          {payment ? t('common.save') : title}
        </Button>
      </div>
    </Form>
  )
}
