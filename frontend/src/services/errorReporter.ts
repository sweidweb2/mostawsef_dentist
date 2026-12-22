import { ApiError, apiRequest } from './api'

/**
 * Client side of the system-error engine: crashes in the UI are sent to
 * `POST /error-logs/client` and show up on the SUPER "System errors" page.
 * Never throws, never reports itself, and stays quiet on repeats.
 */
export type ClientErrorKind = 'render' | 'error' | 'rejection'

const MAX_REPORTS_PER_SESSION = 20
const REPEAT_WINDOW_MS = 60_000

let sent = 0
const recent = new Map<string, number>()
const seen = new WeakSet<object>()

function describe(error: unknown): { name?: string; message: string; stack?: string } {
  if (error instanceof Error) {
    return { name: error.name, message: error.message || error.name, stack: error.stack }
  }
  return { message: typeof error === 'string' ? error : 'Non-error value thrown' }
}

/** API failures are logged by the API itself; aborted requests are not failures. */
function isIgnored(error: unknown): boolean {
  if (error instanceof ApiError) return true
  return (
    error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError')
  )
}

function isRepeat(error: unknown, key: string): boolean {
  if (typeof error === 'object' && error !== null) {
    if (seen.has(error)) return true
    seen.add(error)
  }
  const now = Date.now()
  const last = recent.get(key)
  recent.set(key, now)
  return last !== undefined && now - last < REPEAT_WINDOW_MS
}

export function reportClientError(
  error: unknown,
  kind: ClientErrorKind,
  extra: { componentStack?: string } = {},
): void {
  if (isIgnored(error) || sent >= MAX_REPORTS_PER_SESSION) return
  const info = describe(error)
  if (isRepeat(error, `${kind}:${info.name}:${info.message}`)) return
  sent += 1

  const body = {
    kind,
    name: info.name?.slice(0, 100),
    message: info.message.slice(0, 500),
    stack: info.stack?.slice(0, 4000),
    componentStack: extra.componentStack?.slice(0, 2000),
    route: window.location.pathname.slice(0, 300),
  }
  apiRequest<void>('/error-logs/client', {
    method: 'POST',
    body: JSON.stringify(body),
    skipAuthRefresh: true,
  }).catch(() => {
    // Reporting is best effort: a failed report must never cause another one.
  })
}

let installed = false

/** Window-level safety net for errors outside React rendering (handlers, timers, promises). */
export function installGlobalErrorReporting(): void {
  if (installed) return
  installed = true
  window.addEventListener('error', (event) =>
    reportClientError(event.error ?? event.message, 'error'),
  )
  window.addEventListener('unhandledrejection', (event) =>
    reportClientError(event.reason, 'rejection'),
  )
}

/** Test helper. */
export function resetErrorReporterForTests(): void {
  sent = 0
  recent.clear()
}
