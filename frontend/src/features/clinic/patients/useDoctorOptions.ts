import { useMemo } from 'react'

import type { FilterOption } from '@/components/data-table'
import { useRemoteData } from '@/hooks/useRemoteData'
import { listDoctors } from '@/services/doctors'

const loadDoctors = () => listDoctors()

/** Doctors as filter options (empty while loading or on error — the filter just has no choices). */
export function useDoctorOptions(): FilterOption[] {
  const doctors = useRemoteData(loadDoctors)
  return useMemo(
    () =>
      doctors.status === 'success'
        ? doctors.data.data.map((d) => ({ value: d.id, label: d.name }))
        : [],
    [doctors],
  )
}
