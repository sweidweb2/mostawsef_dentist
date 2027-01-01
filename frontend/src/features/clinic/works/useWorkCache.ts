import { useCallback } from 'react'
import { type QueryKey, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query'
import type { Work } from '@/services/works'

const sameKey = (a: QueryKey, b: QueryKey) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Keeps the cache right after a work or payment write: the open work takes the server's answer at
 * once (no reload flash); works lists, payment pages and timelines, appointments' works,
 * accounting and the patients' list and details (their balance) reload — now when on screen,
 * otherwise the next time they are shown. A patient's visits and the patient picker hold no works
 * or money, so they stay. `patched`: a list the caller already wrote the answer into (e.g. the open
 * appointment's works), left out so it doesn't reload for nothing.
 */
export function useWorkCache() {
  const queryClient = useQueryClient()

  return useCallback(
    (work?: Work, removedId?: string, patched?: QueryKey) => {
      if (work) queryClient.setQueryData(queryKeys.works.detail(work.id), work)
      if (removedId) queryClient.removeQueries({ queryKey: queryKeys.works.detail(removedId) })
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.works.all, 'list'] })
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.works.all, 'payments'] })
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.works.all, 'timeline'] })
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.patients.all, 'list'] })
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.patients.all, 'detail'] })
      void queryClient.invalidateQueries({
        queryKey: queryKeys.visits.all,
        predicate: (query) => !patched || !sameKey(query.queryKey, patched),
      })
      void queryClient.invalidateQueries({ queryKey: queryKeys.accounting.all })
    },
    [queryClient],
  )
}
