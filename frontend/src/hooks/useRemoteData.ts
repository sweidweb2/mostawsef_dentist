import { useCallback, useEffect, useRef, useState } from 'react'

export type RemoteIdle = { status: 'idle' }
export type RemoteLoading = { status: 'loading' }
export type RemoteSuccess<T> = { status: 'success'; data: T }
export type RemoteError = { status: 'error'; error: unknown }

export type RemoteState<T> = RemoteIdle | RemoteLoading | RemoteSuccess<T> | RemoteError

type UseRemoteDataOptions = {
  /** When false, skip the initial fetch. Default true. */
  enabled?: boolean
}

/**
 * Lightweight server-data fetch for a screen/feature.
 * Keeps loading/error/data local — do not dump results into Zustand.
 * A dedicated cache library (e.g. TanStack Query) stays TBD until needed.
 */
export function useRemoteData<T>(load: () => Promise<T>, options: UseRemoteDataOptions = {}) {
  const { enabled = true } = options
  const [state, setState] = useState<RemoteState<T>>({ status: 'idle' })
  const loadRef = useRef(load)

  useEffect(() => {
    loadRef.current = load
  }, [load])

  // Each fetch takes a ticket; only the latest one may write state. Paging quickly (or the
  // component unmounting) must never let an older, slower response overwrite newer data.
  const latestRequest = useRef(0)

  const refetch = useCallback(async () => {
    const ticket = ++latestRequest.current
    setState({ status: 'loading' })
    try {
      const data = await loadRef.current()
      if (ticket === latestRequest.current) setState({ status: 'success', data })
    } catch (error) {
      if (ticket === latestRequest.current) setState({ status: 'error', error })
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    void refetch()
  }, [enabled, refetch, load])

  // Invalidate in-flight requests on unmount.
  useEffect(
    () => () => {
      latestRequest.current += 1
    },
    [],
  )

  return {
    ...state,
    refetch,
    isLoading: state.status === 'loading' || state.status === 'idle',
    isError: state.status === 'error',
    isSuccess: state.status === 'success',
    error: state.status === 'error' ? state.error : undefined,
  }
}
