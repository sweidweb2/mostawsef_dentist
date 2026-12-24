import { AUTH_CSRF_HEADER, AUTH_CSRF_VALUE } from '@shared/auth'

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '') || 'http://localhost:3000/api/v1'

/** Backend error shape: `{ code, message, details? }` (see backend errors/error.middleware.ts). */
export type ApiErrorBody = {
  code?: string
  message?: string
  details?: unknown
}

/** A request that hangs (API stuck, network gone) fails instead of spinning forever. */
export const REQUEST_TIMEOUT_MS = 30_000

/** Abort after `timeoutMs`, or earlier if the caller's own signal aborts. */
function withTimeout(callerSignal: AbortSignal | null | undefined, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
    timeoutMs,
  )
  const onCallerAbort = () => controller.abort(callerSignal?.reason)
  if (callerSignal?.aborted) onCallerAbort()
  else callerSignal?.addEventListener('abort', onCallerAbort, { once: true })

  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer)
      callerSignal?.removeEventListener('abort', onCallerAbort)
    },
  }
}

async function fetchWithTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const timeout = withTimeout(init.signal, timeoutMs)
  try {
    return await fetch(input, { ...init, signal: timeout.signal })
  } finally {
    timeout.done()
  }
}

function toApiError(status: number, data: ApiErrorBody): ApiError {
  return new ApiError(status, data.message || `Request failed (${status})`, data.code)
}

export class ApiError extends Error {
  readonly status: number
  readonly code?: string

  constructor(status: number, message: string, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

/** Tokens the client holds: only the short-lived access token, in memory. The refresh token is an
 * httpOnly cookie (`/api/v1/auth` only) that page scripts can't read. */
export type AuthTokens = {
  accessToken: string
}

/** Bridge so the API client can refresh without importing the Zustand store (cycle-safe). */
export type AuthSessionBridge = {
  getAccessToken: () => string | null | undefined
  /** True while a user is signed in (their refresh cookie may still renew the access token). */
  hasSession: () => boolean
  setTokens: (tokens: AuthTokens) => void
  clearSession: () => void
  /** Re-read the persisted session (another tab may have signed out). */
  syncFromStorage?: () => Promise<void> | void
}

/** Cookie-authenticated auth calls: send the cookie (cross-origin in dev) + the CSRF header. */
export const AUTH_COOKIE_REQUEST: RequestInit = {
  credentials: 'include',
  headers: { [AUTH_CSRF_HEADER]: AUTH_CSRF_VALUE },
}

/**
 * Refresh tokens are single-use: the API treats a replayed one as theft and ends every session.
 * Every tab shares the one refresh cookie, so refreshes are serialized across tabs (Web Locks):
 * a tab waiting for the lock refreshes with the cookie the previous one rotated. Without Web
 * Locks (old browsers, jsdom) it runs unlocked.
 */
const REFRESH_LOCK = 'my-app-auth-refresh'

function withRefreshLock<T>(run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  return locks ? locks.request(REFRESH_LOCK, run) : run()
}

let authSession: AuthSessionBridge | null = null
let refreshInFlight: Promise<boolean> | null = null

export function bindAuthSession(bridge: AuthSessionBridge): void {
  authSession = bridge
}

const SKIP_REFRESH_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/setup',
  '/auth/recover',
  '/auth/refresh',
  '/auth/logout',
])

function shouldSkipRefresh(path: string): boolean {
  const pathname = path.split('?')[0] ?? path
  return SKIP_REFRESH_PATHS.has(pathname)
}

/** A new access token from the refresh cookie (which the API rotates in the same answer). */
async function exchangeRefreshCookie(): Promise<AuthTokens> {
  const response = await fetchWithTimeout(`${API_BASE_URL}/auth/refresh`, {
    method: 'POST',
    ...AUTH_COOKIE_REQUEST,
  })

  const data = (await response.json().catch(() => ({}))) as ApiErrorBody & Partial<AuthTokens>

  if (!response.ok) {
    throw toApiError(response.status, data)
  }

  if (!data.accessToken) {
    throw new ApiError(500, 'Invalid refresh response')
  }

  return { accessToken: data.accessToken }
}

/** The refresh call was answered with a 4xx: the session itself is no longer valid. */
const isRejectedSession = (error: unknown) =>
  error instanceof ApiError && error.status >= 400 && error.status < 500

async function tryRefreshSession(): Promise<boolean> {
  if (refreshInFlight) {
    return refreshInFlight
  }

  refreshInFlight = (async () => {
    const session = authSession
    if (!session?.hasSession()) {
      return false
    }

    try {
      return await withRefreshLock(async () => {
        await session.syncFromStorage?.()
        if (!session.hasSession()) return false // another tab signed out
        session.setTokens(await exchangeRefreshCookie())
        return true
      })
    } catch (error) {
      // Only the API saying no (an expired or revoked session) signs out. A network error or a
      // timeout (the API restarting, say) keeps the session: this request fails, a later one
      // refreshes again.
      if (isRejectedSession(error)) session.clearSession()
      return false
    } finally {
      refreshInFlight = null
    }
  })()

  return refreshInFlight
}

export type ApiRequestOptions = RequestInit & {
  accessToken?: string | null
  /** Skip 401→refresh→retry (auth endpoints and the refresh call itself). */
  skipAuthRefresh?: boolean
  /** Longer limit for slow, legitimate work (e.g. taking a backup). Default `REQUEST_TIMEOUT_MS`. */
  timeoutMs?: number
}

/** Sends with the access token; on 401 refreshes the session once and retries. */
async function sendWithAuth(path: string, options: ApiRequestOptions): Promise<Response> {
  const { accessToken, skipAuthRefresh, timeoutMs, headers, ...rest } = options

  const resolveToken = (override?: string | null) => {
    if (override !== undefined) return override
    return authSession?.getAccessToken() ?? null
  }

  const execute = async (token: string | null) => {
    const response = await fetchWithTimeout(
      `${API_BASE_URL}${path}`,
      {
        ...rest,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
      },
      timeoutMs,
    )
    return response
  }

  let token = resolveToken(accessToken)
  let response = await execute(token)

  const canRefresh =
    response.status === 401 &&
    !skipAuthRefresh &&
    !shouldSkipRefresh(path) &&
    Boolean(authSession?.hasSession())

  if (canRefresh) {
    const refreshed = await tryRefreshSession()
    if (refreshed) {
      token = authSession?.getAccessToken() ?? null
      response = await execute(token)
    }
  }

  return response
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const response = await sendWithAuth(path, options)

  if (response.status === 204) {
    return undefined as T
  }

  const data = (await response.json().catch(() => ({}))) as ApiErrorBody & T

  if (!response.ok) {
    throw toApiError(response.status, data)
  }

  return data as T
}

/** A file from the API (e.g. a backup) as a Blob — same auth and error mapping as `apiRequest`. */
export async function apiDownload(path: string, options: ApiRequestOptions = {}): Promise<Blob> {
  const response = await sendWithAuth(path, options)

  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as ApiErrorBody
    throw toApiError(response.status, data)
  }

  return response.blob()
}

/** Low-level refresh used by auth service; does not touch session bridge. */
export async function refreshTokens(): Promise<AuthTokens> {
  return exchangeRefreshCookie()
}
