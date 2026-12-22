import { useState } from 'react'

import type { RemoteState } from './useRemoteData'

/**
 * The latest successfully loaded value of a `useRemoteData` state — kept while the next
 * request loads, so a table does not blank out on every page/filter change.
 */
export function useLastSuccess<T>(state: RemoteState<T>): T | undefined {
  const [last, setLast] = useState<T | undefined>(undefined)
  // Storing information from previous renders: React's documented pattern (no effect needed).
  if (state.status === 'success' && state.data !== last) {
    setLast(state.data)
  }
  return state.status === 'success' ? state.data : last
}
