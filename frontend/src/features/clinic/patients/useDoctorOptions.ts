import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import type { FilterOption } from '@/components/data-table'
import { queryKeys } from '@/lib/query'

import { doctorsApi } from '../doctors/useDoctors'

/**
 * Doctors as filter options — the same cached list the Doctors and Settings screens use
 * (empty while loading or on error: the filter just has no choices).
 */
export function useDoctorOptions(): FilterOption[] {
  const { data } = useQuery({
    queryKey: queryKeys.doctors.list(),
    queryFn: ({ signal }) => doctorsApi.list(signal),
  })
  return useMemo(() => (data ?? []).map((d) => ({ value: d.id, label: d.name })), [data])
}
