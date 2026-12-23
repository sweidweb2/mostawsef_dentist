import { useCallback } from 'react'
import { type QueryKey, useQuery, useQueryClient } from '@tanstack/react-query'

type Row = { id: string; name: string }

export type CrudListApi<T extends Row, Input> = {
  list: (signal: AbortSignal) => Promise<T[]>
  create: (input: Input) => Promise<T>
  update: (id: string, input: Input) => Promise<T>
  remove: (id: string) => Promise<void>
}

const byName = (a: Row, b: Row) => a.name.localeCompare(b.name)

/** Stable empty list while loading, so memoized consumers don't recompute every render. */
const NO_ROWS: never[] = []

/**
 * A small list sorted by name, with create / update / delete. Mutations wait for the server, then
 * patch the cached list from its answer — no reload, so the screen never flashes back to a
 * skeleton. Other queries of the same resource (`resourceKey`) are marked stale so they reload the
 * next time they are shown.
 */
export function useCrudList<T extends Row, Input>(
  resourceKey: QueryKey,
  listKey: QueryKey,
  api: CrudListApi<T, Input>,
) {
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: listKey, queryFn: ({ signal }) => api.list(signal) })

  const patch = useCallback(
    (update: (list: T[]) => T[]) => {
      queryClient.setQueryData<T[]>(listKey, (list) => (list ? update(list) : list))
      void queryClient.invalidateQueries({ queryKey: resourceKey, refetchType: 'none' })
    },
    [queryClient, listKey, resourceKey],
  )

  const create = useCallback(
    async (input: Input) => {
      const row = await api.create(input)
      patch((list) => [...list, row].sort(byName))
      return row
    },
    [api, patch],
  )

  const update = useCallback(
    async (id: string, input: Input) => {
      const row = await api.update(id, input)
      patch((list) => list.map((r) => (r.id === id ? row : r)).sort(byName))
      return row
    },
    [api, patch],
  )

  const remove = useCallback(
    async (id: string) => {
      await api.remove(id)
      patch((list) => list.filter((r) => r.id !== id))
    },
    [api, patch],
  )

  return {
    items: query.data ?? (NO_ROWS as T[]),
    /** Also true while "Try again" reloads after an error. */
    isLoading: query.isPending || (query.isError && query.isFetching),
    error: query.isFetching ? undefined : (query.error ?? undefined),
    reload: () => void query.refetch(),
    create,
    update,
    remove,
  }
}
