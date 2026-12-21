import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useRemoteData } from '@/hooks/useRemoteData'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

describe('useRemoteData', () => {
  it('refetches when the loader changes (e.g. next page)', async () => {
    const { result, rerender } = renderHook(({ load }) => useRemoteData(load), {
      initialProps: { load: () => Promise.resolve('page-1') },
    })
    await waitFor(() => expect(result.current.status).toBe('success'))

    rerender({ load: () => Promise.resolve('page-2') })
    await waitFor(() => expect(result.current).toMatchObject({ status: 'success', data: 'page-2' }))
  })

  it('ignores a slow older response that resolves after a newer one', async () => {
    const slow = deferred<string>()
    const fast = deferred<string>()

    const { result, rerender } = renderHook(({ load }) => useRemoteData(load), {
      initialProps: { load: () => slow.promise },
    })
    rerender({ load: () => fast.promise })

    await act(async () => {
      fast.resolve('page-2')
      await fast.promise
    })
    await act(async () => {
      slow.resolve('page-1')
      await slow.promise
    })

    expect(result.current).toMatchObject({ status: 'success', data: 'page-2' })
  })
})
