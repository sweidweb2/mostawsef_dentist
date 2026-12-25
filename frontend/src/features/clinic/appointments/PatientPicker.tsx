import { useId, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Search, X } from 'lucide-react'

import { Input } from '@/components/ui/input'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { type PatientOption, searchPatientOptions } from '@/services/appointments'

type PatientPickerProps = {
  id?: string
  value: PatientOption | null
  onChange: (patient: PatientOption | null) => void
  invalid?: boolean
}

const SEARCH_DEBOUNCE_MS = 200

/** Search patients by name, file number or phone, and pick one. */
export function PatientPicker({ id, value, onChange, invalid }: PatientPickerProps) {
  const { t } = useI18n()
  const listId = useId()
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim(), SEARCH_DEBOUNCE_MS)
  // A failed search just shows no options.
  const results = useQuery({
    queryKey: queryKeys.patients.options(term),
    queryFn: ({ signal }) => searchPatientOptions(term, signal),
    enabled: !value,
    placeholderData: keepPreviousData,
  })
  const options = results.data ?? []
  const loading = results.isFetching

  if (value) {
    return (
      <div className="flex h-8 items-center justify-between gap-2 rounded-lg border border-input px-2.5 text-sm">
        <span className="truncate">
          {value.fullName}{' '}
          {value.fileNumber && (
            <span className="text-muted-foreground">
              · <bdi dir="ltr">#{value.fileNumber}</bdi>
            </span>
          )}
        </span>
        <button
          type="button"
          aria-label={t('appointments.changePatient')}
          onClick={() => onChange(null)}
          className="rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-1">
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 start-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          id={id}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('appointments.searchPatient')}
          className="ps-8"
          aria-invalid={invalid || undefined}
          aria-controls={listId}
          autoComplete="off"
        />
      </div>
      <ul
        id={listId}
        aria-label={t('appointments.patientsList')}
        className="max-h-40 overflow-y-auto rounded-lg border border-border text-sm"
      >
        {options.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => onChange(p)}
              className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-start outline-none hover:bg-muted focus-visible:bg-muted"
            >
              <span className="truncate">{p.fullName}</span>
              {p.fileNumber && (
                <bdi dir="ltr" className="shrink-0 text-xs text-muted-foreground">
                  #{p.fileNumber}
                </bdi>
              )}
            </button>
          </li>
        ))}
        {options.length === 0 ? (
          <li className="px-2.5 py-1.5 text-muted-foreground">
            {loading ? t('common.searching') : t('appointments.noPatientsFound')}
          </li>
        ) : null}
      </ul>
    </div>
  )
}
