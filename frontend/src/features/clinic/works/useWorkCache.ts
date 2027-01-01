import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query'
import type { Work } from '@/services/works'

/**
 * Keeps the cache right after a work or payment write: the open work takes the server's answer at
 * once (no reload flash); works lists, payment pages and timelines, appointments' works,
 * accounting and the patients' list and details (their balance) reload — now when on screen,
 * otherwise the next time they are shown. A patient's visits and the patient picker hold no works or money, so they stay.
 */
export function useWorkCache() {
  const queryClient = useQueryClient()

  return useCallback(
    (work?: Work, removedId?: string) => {
      if (work) queryClient.setQueryData(queryKeys.works.detail(work.id), work)
      if (removedId) queryClient.removeQueries({ queryKey: queryKeys.works.detail(removedId) })
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.works.all, 'list'] })
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.works.all, 'payments'] })
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.works.all, 'timeline'] })
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.patients.all, 'list'] })
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.patients.all, 'detail'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.visits.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.accounting.all })
    },
    [queryClient],
  )
}
