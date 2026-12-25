import * as React from 'react'
import { cn } from 'cn'
import { format } from 'date-fns'
import { ar as dateFnsAr, enUS as dateFnsEn, type Locale as DateFnsLocale } from 'date-fns/locale'
import { CalendarIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { type Locale, useI18n } from '@/i18n'

/** date-fns locale per app language. Kept here, not in `i18n/`, so date-fns only loads with a date picker. */
const DATE_FNS_LOCALES: Record<Locale, DateFnsLocale> = { en: dateFnsEn, ar: dateFnsAr }

type DatePickerProps = {
  value?: Date
  onChange?: (date: Date | undefined) => void
  placeholder?: string
  disabled?: boolean
  className?: string
  id?: string
}

function DatePicker({
  value,
  onChange,
  placeholder,
  disabled = false,
  className,
  id,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false)
  const { t, locale } = useI18n()
  const dateLocale = DATE_FNS_LOCALES[locale]

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            id={id}
            type="button"
            variant="outline"
            disabled={disabled}
            data-empty={!value}
            className={cn(
              'w-full justify-start text-start font-normal data-[empty=true]:text-muted-foreground',
              className,
            )}
          />
        }
      >
        <CalendarIcon />
        {value ? (
          format(value, 'PPP', { locale: dateLocale })
        ) : (
          <span>{placeholder ?? t('dataTable.pickDate')}</span>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          locale={dateLocale}
          selected={value}
          onSelect={(date) => {
            onChange?.(date)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

export { DATE_FNS_LOCALES, DatePicker }
export type { DatePickerProps }
