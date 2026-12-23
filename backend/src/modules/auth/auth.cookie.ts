import type { CookieOptions, Request, Response } from 'express'

import { AUTH_CSRF_HEADER, AUTH_CSRF_VALUE } from '../../../../shared/src/auth.js'
import { forbidden } from '../../errors/app-error.js'
import { readCookie } from '../../middleware/cookies.js'

/**
 * The refresh token lives only in this httpOnly cookie — scripts in the page can't read it.
 * Scoped to the auth routes (the only ones that need it) and SameSite=Strict, so the browser
 * never attaches it to a request started by another site.
 */
export const REFRESH_COOKIE = 'refresh_token'
const REFRESH_COOKIE_PATH = '/api/v1/auth'

/** Only whether the request came over HTTPS matters. */
type ReqInfo = Pick<Request, 'secure'>

function cookieOptions(req: ReqInfo): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'strict',
    // HTTPS deployments (behind a proxy: TRUST_PROXY) get a Secure cookie; the desktop app and
    // local dev run on plain http://127.0.0.1 / localhost.
    secure: req.secure,
    path: REFRESH_COOKIE_PATH,
  }
}

export function setRefreshCookie(req: ReqInfo, res: Response, token: string, expiresAt: Date) {
  res.cookie(REFRESH_COOKIE, token, { ...cookieOptions(req), expires: expiresAt })
}

export function clearRefreshCookie(req: ReqInfo, res: Response) {
  res.clearCookie(REFRESH_COOKIE, cookieOptions(req))
}

/** The refresh token from the cookie; null when absent or malformed (→ 401, never a 500). */
export function readRefreshCookie(req: Request): string | null {
  const value = readCookie(req.headers.cookie, REFRESH_COOKIE)
  try {
    return value ? decodeURIComponent(value) : null
  } catch {
    return null // bad %-escape (URIError): treat as no session
  }
}

/** CSRF guard for the cookie-authenticated routes: they must carry the app's custom header. */
export function assertCsrfHeader(req: Request): void {
  if (req.get(AUTH_CSRF_HEADER) !== AUTH_CSRF_VALUE) {
    throw forbidden('Missing request header')
  }
}
