import { DatePicker } from '@/components/ui/date-picker'
import { useI18n } from '@/i18n'

import { formatDay, parseDay } from './date-range'

type DateRangeFilterProps = {
  from: string | undefined
  to: string | undefined
  onChange: (range: { from: string | undefined; to: string | undefined }) => void
}

/** From / To day pickers (values as `yyyy-MM-dd`). Picking an inverted range swaps it. */
export function DateRangeFilter({ from, to, onChange }: DateRangeFilterProps) {
  const { t } = useI18n()
  const set = (next: { from: string | undefined; to: string | undefined }) => {
    if (next.from && next.to && next.from > next.to) onChange({ from: next.to, to: next.from })
    else onChange(next)
  }

  return (
    <div className="grid grid-cols-2 gap-2 sm:flex">
      <DatePicker
        id="filter-from"
        className="sm:w-40"
        placeholder={t('dataTable.fromDate')}
        value={parseDay(from)}
        onChange={(date) => set({ from: formatDay(date), to })}
      />
      <DatePicker
        id="filter-to"
        className="sm:w-40"
        placeholder={t('dataTable.toDate')}
        value={parseDay(to)}
        onChange={(date) => set({ from, to: formatDay(date) })}
      />
    </div>
  )
}
