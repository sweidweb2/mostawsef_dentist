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
  const tokens: AuthTokens = {
    accessToken: 'access-old',
    refreshToken: 'refresh-1',
  }
  let sessionTokens: AuthTokens | null = { ...tokens }
  const setTokens = vi.fn((next: AuthTokens) => {
    sessionTokens = next
  })
  const clearSession = vi.fn(() => {
    sessionTokens = null
  })

  beforeEach(() => {
    sessionTokens = { ...tokens }
    setTokens.mockClear()
    clearSession.mockClear()
    bindAuthSession({
      getAccessToken: () => sessionTokens?.accessToken,
      getRefreshToken: () => sessionTokens?.refreshToken,
      setTokens,
      clearSession,
    })
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('refreshes once on 401 and retries with the new access token', async () => {
    const fetchMock = vi.mocked(fetch)
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ code: 'UNAUTHORIZED', message: 'expired' }, 401))
      .mockResolvedValueOnce(
        jsonResponse({
          accessToken: 'access-new',
          refreshToken: 'refresh-2',
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true }))

    const result = await apiRequest<{ ok: boolean }>('/activity-logs?page=1')

    expect(result).toEqual({ ok: true })
    expect(setTokens).toHaveBeenCalledWith({
      accessToken: 'access-new',
      refreshToken: 'refresh-2',
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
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

  it('reuses tokens another tab already rotated instead of replaying the old refresh token', async () => {
    const fetchMock = vi.mocked(fetch)
    bindAuthSession({
      getAccessToken: () => sessionTokens?.accessToken,
      getRefreshToken: () => sessionTokens?.refreshToken,
      setTokens,
      clearSession,
      // Storage now holds the tokens the other tab got.
      syncFromStorage: () => {
        sessionTokens = { accessToken: 'access-other-tab', refreshToken: 'refresh-other-tab' }
      },
    })
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ code: 'UNAUTHORIZED', message: 'expired' }, 401))
      .mockResolvedValueOnce(jsonResponse({ ok: true }))

    await expect(apiRequest('/activity-logs')).resolves.toEqual({ ok: true })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[1]?.[0])).not.toContain('/auth/refresh')
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer access-other-tab',
    })
    expect(setTokens).not.toHaveBeenCalled()
    expect(clearSession).not.toHaveBeenCalled()
  })

  it('does not refresh when another tab signed out meanwhile', async () => {
    const fetchMock = vi.mocked(fetch)
    bindAuthSession({
      getAccessToken: () => sessionTokens?.accessToken,
      getRefreshToken: () => sessionTokens?.refreshToken,
      setTokens,
      clearSession,
      syncFromStorage: () => {
        sessionTokens = null
      },
    })
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: 'UNAUTHORIZED', message: 'expired' }, 401))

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
