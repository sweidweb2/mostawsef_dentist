import * as React from 'react'
import { cn } from 'cn'
import { format } from 'date-fns'
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { DATE_FNS_LOCALES } from '@/components/ui/date-picker'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useI18n } from '@/i18n'

/** Years shown per page of the year step (4 columns × 5 rows). */
const YEARS_PER_PAGE = 20
/**
 * Pages start at 1991 + n·20, so the first page shown for an empty field is 1991–2010 —
 * where most patients' birth years are — instead of the latest (mostly empty) years.
 */
const PAGE_ANCHOR = 1991
const DEFAULT_YEAR = 2000
const DEFAULT_MIN_YEAR = 1900

type Step = 'year' | 'month' | 'day'

const pageStartOf = (year: number) =>
  PAGE_ANCHOR + Math.floor((year - PAGE_ANCHOR) / YEARS_PER_PAGE) * YEARS_PER_PAGE

const pad = (n: number) => String(n).padStart(2, '0')
const toKey = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

/** `YYYY-MM-DD` → local date, or undefined when empty/invalid. */
function fromKey(key: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!match) return undefined
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isNaN(date.getTime()) ? undefined : date
}

type BirthDatePickerProps = {
  /** `YYYY-MM-DD`, or `''` when not set. */
  value: string
  onChange: (value: string) => void
  id?: string
  placeholder?: string
  disabled?: boolean
  className?: string
  minYear?: number
  'aria-label'?: string
  'aria-invalid'?: boolean
}

/**
 * Date-of-birth picker: choose the year, then the month, then the day. Opens on the
 * 1991–2010 years when empty, on the chosen month when set. Future dates can't be picked.
 */
function BirthDatePicker({
  value,
  onChange,
  id,
  placeholder,
  disabled = false,
  className,
  minYear = DEFAULT_MIN_YEAR,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
}: BirthDatePickerProps) {
  const { t, locale, dir } = useI18n()
  const dateLocale = DATE_FNS_LOCALES[locale]
  const selected = fromKey(value)

  const today = new Date()
  const thisYear = today.getFullYear()
  const thisMonth = today.getMonth()

  const [open, setOpen] = React.useState(false)
  const [step, setStep] = React.useState<Step>('year')
  const [pageStart, setPageStart] = React.useState(pageStartOf(DEFAULT_YEAR))
  const [year, setYear] = React.useState<number | undefined>()
  const [month, setMonth] = React.useState<number | undefined>()

  /** Every opening starts fresh: on the chosen date's month, or on the default years. */
  const handleOpenChange = (next: boolean) => {
    if (next) {
      if (selected) {
        setYear(selected.getFullYear())
        setMonth(selected.getMonth())
        setPageStart(pageStartOf(selected.getFullYear()))
        setStep('day')
      } else {
        setYear(undefined)
        setMonth(undefined)
        setPageStart(pageStartOf(Math.min(DEFAULT_YEAR, thisYear)))
        setStep('year')
      }
    }
    setOpen(next)
  }

  // Picking in one step swaps the grid: move focus into the new grid (the chosen value, or
  // the first pickable one) so keyboard users never fall out of the popup.
  const gridRef = React.useRef<HTMLDivElement>(null)
  const focusGrid = React.useRef(false)
  const goTo = (next: Step) => {
    if (next === step) return
    focusGrid.current = true
    setStep(next)
  }
  React.useEffect(() => {
    if (!focusGrid.current) return
    focusGrid.current = false
    const grid = gridRef.current
    const target =
      grid?.querySelector<HTMLElement>('[aria-pressed="true"], [data-selected-single="true"]') ??
      grid?.querySelector<HTMLElement>('button:not(:disabled)')
    target?.focus()
  }, [step])

  const chooseYear = (y: number) => {
    setYear(y)
    // A month past today in the current year can't stay chosen.
    if (month !== undefined && y === thisYear && month > thisMonth) setMonth(undefined)
    goTo('month')
  }
  const chooseMonth = (m: number) => {
    setMonth(m)
    goTo('day')
  }
  const chooseDay = (date: Date | undefined) => {
    if (!date) return
    onChange(toKey(date))
    setOpen(false)
  }

  const monthName = (m: number, pattern: 'LLL' | 'LLLL') =>
    format(new Date(2000, m, 1), pattern, { locale: dateLocale })

  // ── Navigation row (‹ label ›) for the current step ─────────────────────────
  let navLabel: string
  let prev: { label: string; disabled: boolean; go: () => void }
  let next: { label: string; disabled: boolean; go: () => void }
  if (step === 'year') {
    const last = Math.min(pageStart + YEARS_PER_PAGE - 1, thisYear)
    navLabel = `${Math.max(pageStart, minYear)} – ${last}`
    prev = {
      label: t('birthDatePicker.earlierYears'),
      disabled: pageStart <= minYear,
      go: () => setPageStart(pageStart - YEARS_PER_PAGE),
    }
    next = {
      label: t('birthDatePicker.laterYears'),
      disabled: pageStart + YEARS_PER_PAGE > thisYear,
      go: () => setPageStart(pageStart + YEARS_PER_PAGE),
    }
  } else if (step === 'month') {
    const y = year ?? DEFAULT_YEAR
    navLabel = String(y)
    prev = {
      label: t('birthDatePicker.previousYear'),
      disabled: y <= minYear,
      go: () => chooseYear(y - 1),
    }
    next = {
      label: t('birthDatePicker.nextYear'),
      disabled: y >= thisYear,
      go: () => chooseYear(y + 1),
    }
  } else {
    const y = year ?? DEFAULT_YEAR
    const m = month ?? 0
    navLabel = `${monthName(m, 'LLLL')} ${y}`
    const shift = (delta: number) => {
      const d = new Date(y, m + delta, 1)
      setYear(d.getFullYear())
      setMonth(d.getMonth())
    }
    prev = {
      label: t('birthDatePicker.previousMonth'),
      disabled: y < minYear || (y === minYear && m === 0),
      go: () => shift(-1),
    }
    next = {
      label: t('birthDatePicker.nextMonth'),
      disabled: y > thisYear || (y === thisYear && m >= thisMonth),
      go: () => shift(1),
    }
  }

  // ── Steps: Year › Month › Day, showing what's chosen; earlier steps are clickable ──
  const steps: Array<{ key: Step; text: string; enabled: boolean }> = [
    {
      key: 'year',
      text: year !== undefined ? String(year) : t('birthDatePicker.year'),
      enabled: true,
    },
    {
      key: 'month',
      text: month !== undefined ? monthName(month, 'LLLL') : t('birthDatePicker.month'),
      enabled: year !== undefined,
    },
    {
      key: 'day',
      text: t('birthDatePicker.day'),
      enabled: year !== undefined && month !== undefined,
    },
  ]

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            id={id}
            type="button"
            variant="outline"
            disabled={disabled}
            aria-label={ariaLabel}
            aria-invalid={ariaInvalid || undefined}
            data-empty={!selected}
            className={cn(
              'w-full min-w-0 justify-start overflow-hidden text-start font-normal data-[empty=true]:text-muted-foreground',
              className,
            )}
          />
        }
      >
        <CalendarIcon />
        {selected ? (
          <span className="min-w-0 truncate">
            {format(selected, 'PPP', { locale: dateLocale })}
          </span>
        ) : (
          <span className="min-w-0 truncate">
            {placeholder ?? t('birthDatePicker.placeholder')}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        className="w-76 gap-2"
        align="start"
        aria-label={ariaLabel ?? t('birthDatePicker.title')}
        data-birth-date-picker=""
      >
        <ol className="flex items-center gap-1 text-xs" aria-label={t('birthDatePicker.steps')}>
          {steps.map((s, i) => (
            <li key={s.key} className="flex items-center gap-1">
              {i > 0 ? (
                <ChevronRightIcon
                  aria-hidden
                  className="size-3 text-muted-foreground rtl:-scale-x-100"
                />
              ) : null}
              <button
                type="button"
                disabled={!s.enabled}
                aria-current={s.key === step ? 'step' : undefined}
                onClick={() => goTo(s.key)}
                className={cn(
                  'rounded-md px-2 py-1 font-medium transition-colors',
                  s.key === step
                    ? 'bg-primary/10 text-primary'
                    : s.enabled
                      ? 'text-foreground hover:bg-muted'
                      : 'text-muted-foreground',
                )}
              >
                {s.text}
              </button>
            </li>
          ))}
        </ol>

        <div className="flex items-center justify-between">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={prev.label}
            disabled={prev.disabled}
            // Stays focused at the end of the range, so keyboard users (and Escape) keep their place.
            focusableWhenDisabled
            className="data-disabled:pointer-events-none data-disabled:opacity-50"
            onClick={prev.go}
          >
            <ChevronLeftIcon className="rtl:-scale-x-100" />
          </Button>
          <span className="text-sm font-medium" aria-live="polite">
            <bdi>{navLabel}</bdi>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={next.label}
            disabled={next.disabled}
            // Stays focused at the end of the range, so keyboard users (and Escape) keep their place.
            focusableWhenDisabled
            className="data-disabled:pointer-events-none data-disabled:opacity-50"
            onClick={next.go}
          >
            <ChevronRightIcon className="rtl:-scale-x-100" />
          </Button>
        </div>

        <div ref={gridRef}>
          {step === 'year' ? (
            <div
              className="grid grid-cols-4 gap-1"
              role="group"
              aria-label={t('birthDatePicker.year')}
            >
              {Array.from({ length: YEARS_PER_PAGE }, (_, i) => pageStart + i).map((y) => (
                <GridButton
                  key={y}
                  active={y === year}
                  current={y === thisYear}
                  disabled={y > thisYear || y < minYear}
                  onClick={() => chooseYear(y)}
                >
                  {y}
                </GridButton>
              ))}
            </div>
          ) : null}

          {step === 'month' ? (
            <div
              className="grid grid-cols-3 gap-1"
              role="group"
              aria-label={t('birthDatePicker.month')}
            >
              {Array.from({ length: 12 }, (_, m) => m).map((m) => (
                <GridButton
                  key={m}
                  active={m === month}
                  disabled={(year ?? DEFAULT_YEAR) === thisYear && m > thisMonth}
                  onClick={() => chooseMonth(m)}
                  aria-label={monthName(m, 'LLLL')}
                >
                  {monthName(m, 'LLL')}
                </GridButton>
              ))}
            </div>
          ) : null}

          {step === 'day' ? (
            <Calendar
              mode="single"
              locale={dateLocale}
              dir={dir}
              showOutsideDays={false}
              month={new Date(year ?? DEFAULT_YEAR, month ?? 0, 1)}
              onMonthChange={(d) => {
                setYear(d.getFullYear())
                setMonth(d.getMonth())
              }}
              selected={selected}
              onSelect={chooseDay}
              disabled={[{ after: today }, { before: new Date(minYear, 0, 1) }]}
              className="mx-auto bg-transparent p-0 [--cell-size:--spacing(9)]"
              classNames={{ month_caption: 'hidden', nav: 'hidden' }}
            />
          ) : null}
        </div>

        {selected ? (
          <div className="flex justify-end border-t pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange('')
                setOpen(false)
              }}
            >
              {t('common.clear')}
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

function GridButton({
  active,
  current,
  className,
  ...props
}: React.ComponentProps<'button'> & { active?: boolean; current?: boolean }) {
  return (
    <Button
      type="button"
      variant={active ? 'default' : 'ghost'}
      size="sm"
      aria-pressed={active || undefined}
      className={cn('h-9 font-normal', current && !active && 'ring-1 ring-border', className)}
      {...props}
    />
  )
}

export { BirthDatePicker }
export type { BirthDatePickerProps }
