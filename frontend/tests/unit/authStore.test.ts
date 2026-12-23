import { afterEach, describe, expect, it } from 'vitest'

import { queryClient } from '@/lib/query'
import type { AuthUser } from '@/services/auth'
import { useAuthStore } from '@/stores/authStore'

const user: AuthUser = { id: 'u1', email: 'owner@clinic.test', role: 'SUPER', profile: null }
const tokens = { accessToken: 'a' }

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

    useAuthStore.getState().setTokens({ accessToken: 'a2' })

    expect(queryClient.getQueryCache().getAll()).toHaveLength(1)
  })

  it('signs this tab out when another tab signs out', async () => {
    useAuthStore.setState({ user, tokens })
    // The other tab wrote the signed-out session.
    localStorage.setItem('my-app-auth', JSON.stringify({ state: { user: null }, version: 1 }))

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

describe('authStore token storage', () => {
  const stored = () => JSON.parse(localStorage.getItem('my-app-auth') ?? 'null')

  it('persists who is signed in, never a token', () => {
    useAuthStore.setState({ user, tokens })

    expect(stored()?.state).toEqual({ user })
    expect(localStorage.getItem('my-app-auth')).not.toContain('"a"')
  })

  it('scrubs tokens an older version saved in localStorage', async () => {
    localStorage.setItem(
      'my-app-auth',
      JSON.stringify({
        state: { user, tokens: { accessToken: 'old-a', refreshToken: 'old-r' } },
        version: 0,
      }),
    )

    await useAuthStore.persist.rehydrate()

    expect(useAuthStore.getState().user).toEqual(user)
    expect(useAuthStore.getState().tokens).toBeNull()
    expect(localStorage.getItem('my-app-auth')).not.toContain('old-r')
  })

  it("drops this tab's token when another tab signs in as someone else", async () => {
    useAuthStore.setState({ user, tokens })
    const other: AuthUser = { ...user, id: 'u2', email: 'other@clinic.test' }
    localStorage.setItem('my-app-auth', JSON.stringify({ state: { user: other }, version: 1 }))

    window.dispatchEvent(new StorageEvent('storage', { key: 'my-app-auth' }))
    await Promise.resolve()

    expect(useAuthStore.getState().user).toEqual(other)
    expect(useAuthStore.getState().tokens).toBeNull()
  })

  it('keeps the token when another tab writes the same user', async () => {
    useAuthStore.setState({ user, tokens })
    localStorage.setItem('my-app-auth', JSON.stringify({ state: { user }, version: 1 }))

    window.dispatchEvent(new StorageEvent('storage', { key: 'my-app-auth' }))
    await Promise.resolve()

    expect(useAuthStore.getState().tokens).toEqual(tokens)
  })
})
