import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ApiError,
  apiRequest,
  type AuthTokens,
  bindAuthSession,
  REQUEST_TIMEOUT_MS,
} from '@/services/api'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('apiRequest refresh', () => {
  /** In-memory access token + whether a user is signed in (the refresh token is a cookie). */
  let sessionTokens: AuthTokens | null = null
  let signedIn = true
  const setTokens = vi.fn((next: AuthTokens) => {
    sessionTokens = next
  })
  const clearSession = vi.fn(() => {
    sessionTokens = null
    signedIn = false
  })

  function bind(syncFromStorage?: () => void) {
    bindAuthSession({
      getAccessToken: () => sessionTokens?.accessToken,
      hasSession: () => signedIn,
      setTokens,
      clearSession,
      syncFromStorage,
    })
  }

  beforeEach(() => {
    sessionTokens = { accessToken: 'access-old' }
    signedIn = true
    setTokens.mockClear()
    clearSession.mockClear()
    bind()
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('refreshes once on 401 from the cookie and retries with the new access token', async () => {
    const fetchMock = vi.mocked(fetch)
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ code: 'UNAUTHORIZED', message: 'expired' }, 401))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-new' }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }))

    const result = await apiRequest<{ ok: boolean }>('/activity-logs?page=1')

    expect(result).toEqual({ ok: true })
    expect(setTokens).toHaveBeenCalledWith({ accessToken: 'access-new' })
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // The refresh call carries the cookie and the CSRF header — never a token in the body.
    const [refreshUrl, refreshInit] = fetchMock.mock.calls[1]!
    expect(String(refreshUrl)).toContain('/auth/refresh')
    expect(refreshInit?.credentials).toBe('include')
    expect(refreshInit?.headers).toMatchObject({ 'X-Requested-With': 'fetch' })
    expect(refreshInit?.body).toBeUndefined()

    expect(fetchMock.mock.calls[2]?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer access-new',
    })
  })

  it('renews the access token after a reload (signed in, nothing in memory yet)', async () => {
    sessionTokens = null
    const fetchMock = vi.mocked(fetch)
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ code: 'UNAUTHORIZED', message: 'no token' }, 401))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-new' }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }))

    await expect(apiRequest('/activity-logs')).resolves.toEqual({ ok: true })
    expect(fetchMock.mock.calls[0]?.[1]?.headers).not.toHaveProperty('Authorization')
    expect(fetchMock.mock.calls[2]?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer access-new',
    })
  })

  it('clears the session when refresh fails', async () => {
    const fetchMock = vi.mocked(fetch)
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ code: 'UNAUTHORIZED', message: 'expired' }, 401))
      .mockResolvedValueOnce(jsonResponse({ code: 'UNAUTHORIZED', message: 'bad refresh' }, 401))

    await expect(apiRequest('/activity-logs')).rejects.toBeInstanceOf(ApiError)
    expect(clearSession).toHaveBeenCalled()
  })

  it('keeps the session when the refresh call fails on the network (API restarting)', async () => {
    const fetchMock = vi.mocked(fetch)
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ code: 'UNAUTHORIZED', message: 'expired' }, 401))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))

    await expect(apiRequest('/activity-logs')).rejects.toMatchObject({ status: 401 })
    expect(clearSession).not.toHaveBeenCalled()
  })

  it('does not refresh when another tab signed out meanwhile', async () => {
    const fetchMock = vi.mocked(fetch)
    bind(() => {
      signedIn = false
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: 'UNAUTHORIZED', message: 'expired' }, 401))

    await expect(apiRequest('/activity-logs')).rejects.toMatchObject({ status: 401 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not refresh when nobody is signed in', async () => {
    signedIn = false
    sessionTokens = null
    const fetchMock = vi.mocked(fetch)
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: 'UNAUTHORIZED', message: 'nope' }, 401))

    await expect(apiRequest('/activity-logs')).rejects.toMatchObject({ status: 401 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not refresh auth endpoints', async () => {
    const fetchMock = vi.mocked(fetch)
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: 'UNAUTHORIZED', message: 'nope' }, 401))

    await expect(
      apiRequest('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'a@b.c', password: 'x' }),
        skipAuthRefresh: true,
      }),
    ).rejects.toMatchObject({ status: 401 })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(setTokens).not.toHaveBeenCalled()
  })

  it('maps the backend { code, message } error body onto ApiError', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ code: 'REGISTRATION_CLOSED', message: 'Registration is closed.' }, 403),
    )

    await expect(apiRequest('/auth/register', { method: 'POST' })).rejects.toMatchObject({
      status: 403,
      code: 'REGISTRATION_CLOSED',
      message: 'Registration is closed.',
    })
  })

  it('aborts a request that exceeds the timeout', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(fetch).mockImplementationOnce(
        (_input, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
          }),
      )
      const pending = apiRequest('/activity-logs')
      const assertion = expect(pending).rejects.toMatchObject({ name: 'TimeoutError' })
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
      await assertion
    } finally {
      vi.useRealTimers()
    }
  })
})
