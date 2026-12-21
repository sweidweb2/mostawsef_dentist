import type { RequestHandler } from 'express'

import { ErrorCodes } from '../errors/error-codes.js'

/**
 * DNS-rebinding guard. The desktop API listens on 127.0.0.1; a web page whose domain is rebound
 * to 127.0.0.1 would otherwise be "same origin" with it. Browsers always send the page's own
 * host in `Host`, so only accepting our own `host:port` values blocks that.
 * An empty allowlist disables the check (web/dev, where a reverse proxy owns the hostname).
 */
export function createHostAllowlist(allowedHosts: readonly string[]): RequestHandler {
  const allowed = new Set(allowedHosts.map((host) => host.toLowerCase()))

  return (req, res, next) => {
    if (allowed.size === 0) {
      next()
      return
    }
    const host = req.headers.host?.toLowerCase()
    if (host && allowed.has(host)) {
      next()
      return
    }
    res.status(403).json({ code: ErrorCodes.FORBIDDEN, message: 'Host not allowed' })
  }
}
