import { timingSafeEqual } from 'node:crypto'
import type { RequestHandler } from 'express'

import { ErrorCodes } from '../errors/error-codes.js'

/** Cookie the desktop shell sets on its own window's session (httpOnly, per launch). */
export const LOCAL_ACCESS_COOKIE = 'app_access'

const HEALTH_PATH = /^\/api\/v1\/health(\/|$)/

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index === -1) continue
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim()
  }
  return null
}

function sameSecret(given: string, expected: Buffer): boolean {
  const buffer = Buffer.from(given)
  return buffer.length === expected.length && timingSafeEqual(buffer, expected)
}

/**
 * Desktop guard: the clinic routes have no sign-in, and the API listens on 127.0.0.1, so any
 * other local process (or another Windows account) could read every patient record. With a
 * token configured, `/api/*` answers only requests carrying the shell's per-launch cookie —
 * i.e. the app window. Health probes stay open (the shell polls them before any window exists),
 * and so do the static SPA files (they hold no data; the error page's "Try again" loads `/`).
 * No token (web/dev) = no check.
 */
export function createLocalAccessGuard(token: string | undefined): RequestHandler {
  if (!token) {
    return (_req, _res, next) => next()
  }
  const expected = Buffer.from(token)

  return (req, res, next) => {
    const path = req.path
    if (!path.startsWith('/api/') || HEALTH_PATH.test(path)) {
      next()
      return
    }
    const given = readCookie(req.headers.cookie, LOCAL_ACCESS_COOKIE)
    if (given && sameSecret(given, expected)) {
      next()
      return
    }
    res.status(403).json({ code: ErrorCodes.FORBIDDEN, message: 'Access denied' })
  }
}
