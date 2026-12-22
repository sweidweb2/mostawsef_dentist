import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { Request, RequestHandler } from 'express'

/** Accept a caller's id only when it looks like an id — it is echoed, logged, and stored. */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/
const MAX_USER_AGENT_LENGTH = 300

/**
 * Who/where of the current request, readable anywhere below the HTTP layer (services, the
 * logging engines) without passing `req` around. `userId` is read live, so it reflects
 * `authenticate` even though that runs after this context is bound.
 */
export type RequestContext = {
  readonly requestId: string | null
  readonly userId: string | null
  readonly ip: string | null
  readonly userAgent: string | null
  readonly method: string
  /** Path only — query strings can carry search terms (patient names). */
  readonly path: string
}

const storage = new AsyncLocalStorage<RequestContext>()

export function getRequestContext(): RequestContext | undefined {
  return storage.getStore()
}

export function pathOnly(url: string): string {
  return url.split('?')[0] ?? url
}

/** Sets `req.requestId` (and echoes it) — first middleware, so every log line carries it. */
export const requestContext: RequestHandler = (req, res, next) => {
  const headerId = req.header('x-request-id')?.trim()
  const requestId = headerId && REQUEST_ID_PATTERN.test(headerId) ? headerId : randomUUID()

  req.requestId = requestId
  res.setHeader('x-request-id', requestId)
  next()
}

function contextFor(req: Request): RequestContext {
  const userAgent = req.header('user-agent')
  return {
    requestId: req.requestId ?? null,
    get userId() {
      return req.user?.id ?? null
    },
    ip: req.ip ?? null,
    userAgent: userAgent ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null,
    method: req.method,
    path: pathOnly(req.originalUrl),
  }
}

/**
 * Runs the rest of the chain inside the request's async context. Mount it AFTER the body
 * parser: stream callbacks of body parsing would otherwise drop the context.
 */
export const bindRequestContext: RequestHandler = (req, _res, next) => {
  storage.run(contextFor(req), next)
}
