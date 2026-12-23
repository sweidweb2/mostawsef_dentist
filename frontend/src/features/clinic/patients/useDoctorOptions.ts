import { useMemo } from 'react'

import type { FilterOption } from '@/components/data-table'

import { useDoctors } from '../doctors/useDoctors'

/**
 * Doctors as filter options — the same cached list the Doctors and Settings screens use
 * (empty while loading or on error: the filter just has no choices).
 */
export function useDoctorOptions(): FilterOption[] {
  const { doctors } = useDoctors()
  return useMemo(() => doctors.map((d) => ({ value: d.id, label: d.name })), [doctors])
}
