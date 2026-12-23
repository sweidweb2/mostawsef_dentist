import { afterEach, describe, expect, it } from 'vitest'

import { queryClient } from '@/lib/query'
import type { AuthUser } from '@/services/auth'
import { useAuthStore } from '@/stores/authStore'

const user: AuthUser = { id: 'u1', email: 'owner@clinic.test', role: 'SUPER', profile: null }
const tokens = { accessToken: 'a', refreshToken: 'r' }

afterEach(() => {
  useAuthStore.setState({ user: null, tokens: null })
  queryClient.clear()
  localStorage.clear()
})

describe('authStore session end', () => {
  it('drops every cached API response when the session ends', () => {
    useAuthStore.setState({ user, tokens })
    queryClient.setQueryData(['patients', 'list', {}], { items: [{ id: 'p1' }] })

    useAuthStore.getState().clearSession()

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })

  it('keeps the cache while the session continues (token rotation)', () => {
    useAuthStore.setState({ user, tokens })
    queryClient.setQueryData(['doctors', 'list'], [])

    useAuthStore.getState().setTokens({ accessToken: 'a2', refreshToken: 'r2' })

    expect(queryClient.getQueryCache().getAll()).toHaveLength(1)
  })

  it('signs this tab out when another tab signs out', async () => {
    useAuthStore.setState({ user, tokens })
    // The other tab wrote the signed-out session.
    localStorage.setItem(
      'my-app-auth',
      JSON.stringify({ state: { user: null, tokens: null }, version: 0 }),
    )

    window.dispatchEvent(new StorageEvent('storage', { key: 'my-app-auth' }))
    await Promise.resolve()

    expect(useAuthStore.getState().user).toBeNull()
    expect(useAuthStore.getState().tokens).toBeNull()
  })

  it('ignores storage changes of other keys', async () => {
    useAuthStore.setState({ user, tokens })

    window.dispatchEvent(new StorageEvent('storage', { key: 'clinic-locale' }))
    await Promise.resolve()

    expect(useAuthStore.getState().user).toEqual(user)
  })
})
