import { type FormEvent, type ReactNode, useState } from 'react'
import {
  addDays,
  CALENDAR_BLOCK_KINDS,
  CALENDAR_BLOCK_SCOPES,
  daysBetween,
  MAX_REPEAT_INTERVAL,
  weekDayOf,
  WEEKEND_DAYS,
  WORK_DAYS,
} from '@shared/calendar-blocks'
import { dateOfKey } from '@shared/dates'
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { type Translate, useI18n } from '@/i18n'
import { type FieldErrors, parseForm } from '@/lib/form'
import type { DoctorOption } from '@/services/appointments'
import {
  type CalendarBlockInput,
  type CalendarBlockKind,
  type CalendarBlockOccurrence,
  type CalendarBlockScope,
  type CalendarBlockUpdate,
  type WeekDay,
} from '@/services/calendarBlocks'

import { FormActions } from '../components/FormDialogFooter'
import {
  PanelSection,
  SidePanelBody,
  SidePanelFooter,
  SidePanelHeader,
} from '../components/SidePanel'
import { useUnsavedChanges } from '../components/useUnsavedChanges'
import {
  ALL_WEEK_DAYS,
  choiceOf,
  customOf,
  daysLabel,
  REPEAT_CHOICES,
  REPEAT_UNITS,
  type RepeatChoice,
  type RepeatUnit,
  ruleOf,
  weekDayName,
} from './repeat'

type Slot = { date: string; startTime: string; endTime: string }

export type TimeBlockFormState =
  | ({ mode: 'create' } & Slot)
  /** One day of a block, as clicked on the calendar. */
  | { mode: 'edit'; occurrence: CalendarBlockOccurrence }

type FormState = Slot & {
  kind: CalendarBlockKind
  title: string
  /** '' = the whole clinic. */
  doctorId: string
  repeat: RepeatChoice
  /** "Custom": every `customInterval` `customUnit`s, on `customDays` for weeks. */
  customUnit: RepeatUnit
  customInterval: string
  customDays: WeekDay[]
  ends: 'never' | 'on'
  repeatUntil: string
  scope: CalendarBlockScope
}

type FormField =
  'title' | 'date' | 'startTime' | 'endTime' | 'customInterval' | 'customDays' | 'repeatUntil'

/** The doctor select's value for "whole clinic" (a select item can't be the empty string). */
const WHOLE_CLINIC = 'clinic'

const formSchema = (t: Translate) =>
  z
    .object({
      title: z.string().max(120, t('calendarBlocks.errors.titleTooLong')),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, t('appointments.errors.dateRequired')),
      startTime: z.string().regex(/^\d{2}:\d{2}$/, t('appointments.errors.startRequired')),
      endTime: z.string().regex(/^\d{2}:\d{2}$/, t('appointments.errors.endRequired')),
      repeat: z.string(),
      customUnit: z.string(),
      customInterval: z.string(),
      customDays: z.array(z.number()),
      ends: z.string(),
      repeatUntil: z.string(),
    })
    .refine((v) => v.endTime > v.startTime, {
      message: t('appointments.errors.endAfterStart'),
      path: ['endTime'],
    })
    .refine(
      (v) =>
        v.repeat !== 'custom' ||
        (/^\d+$/.test(v.customInterval) &&
          Number(v.customInterval) >= 1 &&
          Number(v.customInterval) <= MAX_REPEAT_INTERVAL),
      {
        message: t('calendarBlocks.errors.intervalRange', { max: MAX_REPEAT_INTERVAL }),
        path: ['customInterval'],
      },
    )
    .refine((v) => v.repeat !== 'custom' || v.customUnit !== 'WEEKLY' || v.customDays.length > 0, {
      message: t('calendarBlocks.errors.chooseDays'),
      path: ['customDays'],
    })
    .refine(
      (v) =>
        v.repeat === 'none' ||
        v.ends === 'never' ||
        (/^\d{4}-\d{2}-\d{2}$/.test(v.repeatUntil) && v.repeatUntil >= v.date),
      { message: t('calendarBlocks.errors.endBeforeStart'), path: ['repeatUntil'] },
    )

function initialState(state: TimeBlockFormState): FormState {
  if (state.mode === 'create') {
    return {
      date: state.date,
      startTime: state.startTime,
      endTime: state.endTime,
      kind: 'FREE',
      title: '',
      doctorId: '',
      repeat: 'none',
      customUnit: 'WEEKLY',
      customInterval: '1',
      customDays: [weekDayOf(state.date)],
      ends: 'never',
      repeatUntil: '',
      scope: 'all',
    }
  }
  const { date, block } = state.occurrence
  const repeat = choiceOf(block)
  const custom = customOf(block, date)
  return {
    // The clicked day, not the series' first day.
    date,
    startTime: block.startTime,
    endTime: block.endTime,
    kind: block.kind,
    title: block.title ?? '',
    doctorId: block.doctor?.id ?? '',
    repeat,
    customUnit: custom.unit,
    customInterval: String(custom.interval),
    customDays: custom.days,
    ends: block.repeatUntil ? 'on' : 'never',
    repeatUntil: block.repeatUntil ?? '',
    scope: block.repeat === 'NONE' ? 'all' : 'this',
  }
}

type TimeBlockFormProps = {
  state: TimeBlockFormState
  doctors: DoctorOption[]
  /** X, Escape: closes the side panel (the page asks first about unsaved edits). */
  onClose: () => void
  /** Cancel: closes without asking (the user chose to drop the edits). */
  onCancel: () => void
  onCreate: (input: CalendarBlockInput) => void
  onUpdate: (id: string, input: CalendarBlockUpdate) => void
  onDelete: (id: string, target: { scope: CalendarBlockScope; date?: string }) => void
  /** The date / times as typed, so switching to an appointment keeps them. */
  onSlotChange?: (slot: Slot) => void
  /** Under the title, e.g. the appointment / free time switch of a new entry. */
  headerExtra?: ReactNode
}

/**
 * Create / edit / delete free or unavailable time, once or repeating, in the calendar's side
 * panel. The panel closes at once on submit (the save is optimistic).
 */
export function TimeBlockForm({
  state,
  doctors: activeDoctors,
  onClose,
  onCancel,
  onCreate,
  onUpdate,
  onDelete,
  onSlotChange,
  headerExtra,
}: TimeBlockFormProps) {
  const { t, intl, locale, formatDate } = useI18n()
  // Mounted per opening (the page keys it by what it edits).
  const [initial] = useState<FormState>(() => initialState(state))
  const [form, setForm] = useState<FormState>(initial)
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  useUnsavedChanges(JSON.stringify(form) !== JSON.stringify(initial))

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

  const isEdit = state.mode === 'edit'
  const occurrence = isEdit ? state.occurrence : null
  const isRepeating = occurrence !== null && occurrence.block.repeat !== 'NONE'
  // One occurrence on its own becomes a once-only block: the repeat fields don't apply to it.
  const repeatLocked = isRepeating && form.scope === 'this'
  // A blocked doctor kept on the block stays choosable even if inactive since.
  const ownDoctor = occurrence?.block.doctor ?? null
  const doctors =
    ownDoctor && !activeDoctors.some((d) => d.id === ownDoctor.id)
      ? [...activeDoctors, ownDoctor]
      : activeDoctors

  function submit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(formSchema(t), form)
    if (!parsed.success) {
      setErrors(parsed.fieldErrors)
      return
    }
    const rule = ruleOf(form.repeat, form.date, {
      unit: form.customUnit,
      interval: Number(form.customInterval),
      days: form.customDays,
    })
    const input: CalendarBlockInput = {
      kind: form.kind,
      title: form.title.trim() || null,
      doctorId: form.doctorId || null,
      date: form.date,
      startTime: form.startTime,
      endTime: form.endTime,
      ...rule,
      repeatUntil: rule.repeat !== 'NONE' && form.ends === 'on' ? form.repeatUntil : null,
    }
    if (!occurrence) {
      onCreate(input)
      return
    }
    if (!isRepeating) {
      onUpdate(occurrence.block.id, { ...input, scope: 'all' })
      return
    }
    const { date, repeat, interval, weekDays, repeatUntil, ...own } = input
    if (form.scope === 'this') {
      onUpdate(occurrence.block.id, {
        ...own,
        date,
        scope: 'this',
        occurrenceDate: occurrence.date,
      })
      return
    }
    // Following / all: a new date moves the series by as many days. The repeat settings are sent
    // only when changed, so a moved series keeps its pattern (its week days move with it).
    const before = occurrence.block
    const repeatChanged =
      repeat !== before.repeat ||
      interval !== before.interval ||
      weekDays.join() !== before.weekDays.join() ||
      repeatUntil !== before.repeatUntil
    onUpdate(occurrence.block.id, {
      ...own,
      ...(date !== occurrence.date ? { date } : {}),
      ...(repeatChanged ? { repeat, interval, weekDays, repeatUntil } : {}),
      scope: form.scope,
      occurrenceDate: occurrence.date,
    })
  }

  const doctorItems: Record<string, string> = {
    [WHOLE_CLINIC]: t('calendarBlocks.wholeClinic'),
    ...Object.fromEntries(doctors.map((d) => [d.id, d.name])),
  }
  const kindItems = Object.fromEntries(
    CALENDAR_BLOCK_KINDS.map((k) => [k, t(`calendarBlocks.kinds.${k}`)]),
  ) as Record<string, string>
  // Monthly / yearly count from the series' first day: for "all events" that is the series' own
  // first day (moved as far as the date is), else the date in the form.
  const firstDay =
    form.date && isRepeating && form.scope === 'all'
      ? addDays(occurrence.block.date, daysBetween(occurrence.date, form.date))
      : form.date
  const day = firstDay ? dateOfKey(firstDay) : null
  const repeatLabel = (choice: RepeatChoice): string => {
    switch (choice) {
      case 'workDays':
        return t('calendarBlocks.repeats.workDays', { days: daysLabel(WORK_DAYS, intl) })
      case 'weekend':
        return t('calendarBlocks.repeats.weekend', { days: daysLabel(WEEKEND_DAYS, intl) })
      case 'weekly':
        return t('calendarBlocks.repeats.weekly', {
          day: form.date ? weekDayName(weekDayOf(form.date), intl) : '…',
        })
      case 'monthly':
        return t('calendarBlocks.repeats.monthly', { day: day ? String(day.getDate()) : '…' })
      case 'yearly':
        return t('calendarBlocks.repeats.yearly', {
          date: day ? formatDate(day, { month: 'long', day: 'numeric' }) : '…',
        })
      default:
        return t(`calendarBlocks.repeats.${choice}`)
    }
  }
  // A monthly repeat on the 29th–31st skips the months without that day; 29 February, the
  // years that aren't leap years. Said under the choice, so it is no surprise.
  const unit =
    form.repeat === 'monthly'
      ? 'MONTHLY'
      : form.repeat === 'yearly'
        ? 'YEARLY'
        : form.repeat === 'custom'
          ? form.customUnit
          : null
  const skipNote =
    !day || repeatLocked
      ? null
      : unit === 'MONTHLY' && day.getDate() > 28
        ? t('calendarBlocks.skipMonthsNote', { day: String(day.getDate()) })
        : unit === 'YEARLY' && day.getMonth() === 1 && day.getDate() === 29
          ? t('calendarBlocks.leapYearsNote')
          : null
  const repeatItems = Object.fromEntries(REPEAT_CHOICES.map((c) => [c, repeatLabel(c)]))
  const unitItems = Object.fromEntries(
    REPEAT_UNITS.map((u) => [u, t(`calendarBlocks.units.${u}`)]),
  ) as Record<string, string>
  const endsItems = { never: t('calendarBlocks.endsNever'), on: t('calendarBlocks.endsOn') }
  // The week starts on Saturday in Arabic (like the calendar), Sunday in English.
  const weekOrder =
    locale === 'ar' ? ([6, 0, 1, 2, 3, 4, 5] as const satisfies readonly WeekDay[]) : ALL_WEEK_DAYS
  const toggleDay = (d: WeekDay) =>
    set(
      'customDays',
      form.customDays.includes(d)
        ? form.customDays.filter((x) => x !== d)
        : [...form.customDays, d],
    )

  return (
    <Form
      onSubmit={submit}
      noValidate
      className="min-h-0 flex-1 gap-0"
      aria-label={isEdit ? t('calendarBlocks.editBlock') : t('calendarBlocks.newBlock')}
    >
      <SidePanelHeader
        title={isEdit ? t('calendarBlocks.editBlock') : t('calendarBlocks.newBlock')}
        description={
          isEdit ? t('calendarBlocks.editDescription') : t('calendarBlocks.createDescription')
        }
        onClose={onClose}
      >
        {headerExtra}
      </SidePanelHeader>
      <SidePanelBody className={isEdit ? 'inline-fields' : undefined}>
        <PanelSection
          title={t('calendarBlocks.sections.details')}
          forceOpen={Boolean(errors.title)}
        >
          <FieldGroup className="gap-4">
            {isRepeating ? (
              <Field>
                <FieldLabel id="block-scope-label">{t('calendarBlocks.scope')}</FieldLabel>
                <RadioGroup
                  aria-labelledby="block-scope-label"
                  value={form.scope}
                  onValueChange={(v) => set('scope', v as CalendarBlockScope)}
                >
                  {CALENDAR_BLOCK_SCOPES.map((scope) => (
                    <label key={scope} className="flex items-center gap-2 text-sm">
                      <RadioGroupItem value={scope} />
                      {t(`calendarBlocks.scopes.${scope}`)}
                    </label>
                  ))}
                </RadioGroup>
              </Field>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel htmlFor="block-kind">{t('calendarBlocks.kind')}</FieldLabel>
                <Select
                  items={kindItems}
                  value={form.kind}
                  onValueChange={(v) => v && set('kind', v as CalendarBlockKind)}
                >
                  <SelectTrigger id="block-kind" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CALENDAR_BLOCK_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {kindItems[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="block-doctor">{t('calendarBlocks.doctor')}</FieldLabel>
                <Select
                  items={doctorItems}
                  value={form.doctorId || WHOLE_CLINIC}
                  onValueChange={(v) =>
                    set('doctorId', !v || v === WHOLE_CLINIC ? '' : (v as string))
                  }
                >
                  <SelectTrigger id="block-doctor" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={WHOLE_CLINIC}>{t('calendarBlocks.wholeClinic')}</SelectItem>
                    {doctors.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field data-invalid={Boolean(errors.title) || undefined}>
              <FieldLabel htmlFor="block-title">{t('calendarBlocks.title')}</FieldLabel>
              <Input
                id="block-title"
                value={form.title}
                placeholder={t('calendarBlocks.titlePlaceholder')}
                onChange={(e) => set('title', e.target.value)}
                aria-invalid={Boolean(errors.title) || undefined}
              />
              <FieldError>{errors.title}</FieldError>
            </Field>
          </FieldGroup>
        </PanelSection>
        <PanelSection
          title={t('calendarBlocks.sections.time')}
          forceOpen={Boolean(errors.date || errors.startTime || errors.endTime)}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field className="col-span-2" data-invalid={Boolean(errors.date) || undefined}>
              <FieldLabel htmlFor="block-date">{t('appointments.date')}</FieldLabel>
              <Input
                id="block-date"
                type="date"
                value={form.date}
                onChange={(e) => set('date', e.target.value)}
                aria-invalid={Boolean(errors.date) || undefined}
              />
              <FieldError>{errors.date}</FieldError>
            </Field>
            <Field data-invalid={Boolean(errors.startTime) || undefined}>
              <FieldLabel htmlFor="block-start">{t('appointments.start')}</FieldLabel>
              <Input
                id="block-start"
                type="time"
                step={300}
                value={form.startTime}
                onChange={(e) => set('startTime', e.target.value)}
              />
              <FieldError>{errors.startTime}</FieldError>
            </Field>
            <Field data-invalid={Boolean(errors.endTime) || undefined}>
              <FieldLabel htmlFor="block-end">{t('appointments.end')}</FieldLabel>
              <Input
                id="block-end"
                type="time"
                step={300}
                value={form.endTime}
                onChange={(e) => set('endTime', e.target.value)}
              />
              <FieldError>{errors.endTime}</FieldError>
            </Field>
          </div>
        </PanelSection>
        <PanelSection
          title={t('calendarBlocks.sections.repeat')}
          forceOpen={Boolean(errors.customInterval || errors.customDays || errors.repeatUntil)}
        >
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="block-repeat">{t('calendarBlocks.repeat')}</FieldLabel>
              <Select
                items={repeatItems}
                value={form.repeat}
                onValueChange={(v) => v && set('repeat', v as RepeatChoice)}
                disabled={repeatLocked}
              >
                <SelectTrigger
                  id="block-repeat"
                  className="w-full"
                  aria-describedby={repeatLocked ? 'block-repeat-locked' : undefined}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REPEAT_CHOICES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {repeatItems[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {repeatLocked ? (
                <FieldDescription id="block-repeat-locked">
                  {t('calendarBlocks.scopeThisNote')}
                </FieldDescription>
              ) : skipNote ? (
                <FieldDescription>{skipNote}</FieldDescription>
              ) : null}
            </Field>

            {form.repeat === 'custom' && !repeatLocked ? (
              <Field data-invalid={Boolean(errors.customInterval) || undefined}>
                <FieldLabel htmlFor="block-interval">{t('calendarBlocks.repeatEvery')}</FieldLabel>
                <div className="flex gap-2">
                  <Input
                    id="block-interval"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_REPEAT_INTERVAL}
                    className="w-20"
                    value={form.customInterval}
                    onChange={(e) => set('customInterval', e.target.value)}
                    aria-invalid={Boolean(errors.customInterval) || undefined}
                  />
                  <Select
                    items={unitItems}
                    value={form.customUnit}
                    onValueChange={(v) => v && set('customUnit', v as RepeatUnit)}
                  >
                    <SelectTrigger
                      id="block-unit"
                      className="flex-1"
                      aria-label={t('calendarBlocks.repeatUnit')}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {REPEAT_UNITS.map((u) => (
                        <SelectItem key={u} value={u}>
                          {unitItems[u]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <FieldError>{errors.customInterval}</FieldError>
              </Field>
            ) : null}

            {form.repeat === 'custom' && form.customUnit === 'WEEKLY' && !repeatLocked ? (
              <Field data-invalid={Boolean(errors.customDays) || undefined}>
                <FieldLabel id="block-days-label">{t('calendarBlocks.weekDays')}</FieldLabel>
                <div
                  role="group"
                  aria-labelledby="block-days-label"
                  className="flex flex-wrap gap-1.5"
                >
                  {weekOrder.map((d) => (
                    <Button
                      key={d}
                      type="button"
                      size="sm"
                      variant={form.customDays.includes(d) ? 'default' : 'outline'}
                      aria-pressed={form.customDays.includes(d)}
                      aria-label={weekDayName(d, intl)}
                      onClick={() => toggleDay(d)}
                    >
                      {weekDayName(d, intl, 'short')}
                    </Button>
                  ))}
                </div>
                <FieldError>{errors.customDays}</FieldError>
              </Field>
            ) : null}

            {form.repeat !== 'none' && !repeatLocked ? (
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel htmlFor="block-ends">{t('calendarBlocks.ends')}</FieldLabel>
                  <Select
                    items={endsItems}
                    value={form.ends}
                    onValueChange={(v) => v && set('ends', v as FormState['ends'])}
                  >
                    <SelectTrigger id="block-ends" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="never">{endsItems.never}</SelectItem>
                      <SelectItem value="on">{endsItems.on}</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                {form.ends === 'on' ? (
                  <Field data-invalid={Boolean(errors.repeatUntil) || undefined}>
                    <FieldLabel htmlFor="block-until">{t('calendarBlocks.endDate')}</FieldLabel>
                    <Input
                      id="block-until"
                      type="date"
                      min={form.date}
                      value={form.repeatUntil}
                      onChange={(e) => set('repeatUntil', e.target.value)}
                      aria-invalid={Boolean(errors.repeatUntil) || undefined}
                    />
                    <FieldError>{errors.repeatUntil}</FieldError>
                  </Field>
                ) : null}
              </div>
            ) : null}
          </FieldGroup>
        </PanelSection>
      </SidePanelBody>
      <SidePanelFooter>
        <FormActions
          isEdit={isEdit}
          onDelete={
            occurrence
              ? () =>
                  onDelete(occurrence.block.id, {
                    scope: isRepeating ? form.scope : 'all',
                    date: occurrence.date,
                  })
              : undefined
          }
          onCancel={onCancel}
        />
      </SidePanelFooter>
    </Form>
  )
}
