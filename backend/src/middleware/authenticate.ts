import type { RequestHandler } from 'express'

import type { AppConfig } from '../config/index.js'
import { unauthorized } from '../errors/app-error.js'
import { verifyAccessToken } from '../modules/auth/auth.tokens.js'

/**
 * Require a valid Bearer access JWT. Attaches `req.user`.
 * Built once per app with the loaded config — never re-reads env per request.
 */
export function createAuthenticate(config: AppConfig): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization
    if (!header?.startsWith('Bearer ')) {
      next(unauthorized())
      return
    }

    const token = header.slice('Bearer '.length).trim()
    if (!token) {
      next(unauthorized())
      return
    }

    try {
      const payload = verifyAccessToken(config, token)
      req.user = {
        id: payload.sub,
        roles: [payload.role],
      }
    } catch {
      next(unauthorized('Invalid or expired access token'))
      return
    }
    next()
  }
}
