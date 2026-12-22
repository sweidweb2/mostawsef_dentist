import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

const MAX_LIMIT = 100

function positiveInt(raw: string | null, fallback: number, max = Number.MAX_SAFE_INTEGER) {
  const value = Number(raw)
  return Number.isInteger(value) && value > 0 ? Math.min(value, max) : fallback
}

export type ListParamPatch = Record<string, string | number | undefined>

/**
 * Paginated-list state (page, limit, filters) kept in the URL, so it survives reloads and the
 * back button and can be shared. Changing anything but `page` goes back to page 1.
 */
export function useListSearchParams(defaultLimit = 20) {
  const [params, setParams] = useSearchParams()

  const page = positiveInt(params.get('page'), 1)
  const limit = positiveInt(params.get('limit'), defaultLimit, MAX_LIMIT)

  const get = useCallback((key: string) => params.get(key) || undefined, [params])

  const update = useCallback(
    (patch: ListParamPatch) => {
      setParams((prev) => {
        const next = new URLSearchParams(prev)
        for (const [key, value] of Object.entries(patch)) {
          if (value === undefined || value === '') next.delete(key)
          else next.set(key, String(value))
        }
        if (!('page' in patch)) next.delete('page')
        if (next.get('page') === '1') next.delete('page')
        return next
      })
    },
    [setParams],
  )

  /** Clear every filter; keep the page size. */
  const reset = useCallback(() => {
    setParams((prev) => {
      const next = new URLSearchParams()
      const keptLimit = prev.get('limit')
      if (keptLimit) next.set('limit', keptLimit)
      return next
    })
  }, [setParams])

  const hasFilters = [...params.keys()].some((key) => key !== 'page' && key !== 'limit')

  return { page, limit, get, update, reset, hasFilters }
}
