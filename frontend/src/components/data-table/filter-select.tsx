import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useI18n } from '@/i18n'

export type FilterOption = { value: string; label: string }

const ALL = '__all__'

type FilterSelectProps = {
  label: string
  value: string | undefined
  options: readonly FilterOption[]
  onChange: (value: string | undefined) => void
  /** Text of the "no filter" entry (default "All"); `null` hides it (a value is then required). */
  allLabel?: string | null
  className?: string
}

/** A single-choice filter. The trigger reads "<label>: <choice>". */
export function FilterSelect({
  label,
  value,
  options,
  onChange,
  allLabel,
  className = 'w-full sm:w-44',
}: FilterSelectProps) {
  const { t } = useI18n()
  const entries =
    allLabel === null
      ? options
      : [{ value: ALL, label: allLabel ?? t('dataTable.all') }, ...options]
  const items = Object.fromEntries(entries.map((o) => [o.value, `${label}: ${o.label}`]))

  return (
    <Select
      items={items}
      value={value ?? (allLabel === null ? null : ALL)}
      onValueChange={(next) => onChange(!next || next === ALL ? undefined : String(next))}
    >
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {entries.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
