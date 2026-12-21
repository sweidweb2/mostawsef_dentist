import type { ErrorRequestHandler, RequestHandler } from 'express'
import { ZodError } from 'zod'

import { getLogger } from '../logging/index.js'
import { getLoggingService } from '../modules/logging/index.js'
import { AppError } from './app-error.js'
import { ErrorCodes } from './error-codes.js'
import { describeError } from './error-sanitize.js'

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new AppError(ErrorCodes.NOT_FOUND, 'Route not found', 404))
}

/**
 * Client errors raised by express.json / body-parser (malformed JSON, too large, bad charset…).
 * They carry `type` + a 4xx `status`; they are the caller's fault, so never 500 and never stored.
 */
function bodyParserClientError(err: unknown): { status: number; message: string } | null {
  if (typeof err !== 'object' || err === null || !('type' in err)) return null
  const { type, status, statusCode } = err as {
    type?: unknown
    status?: unknown
    statusCode?: unknown
  }
  const code = typeof status === 'number' ? status : statusCode
  if (typeof type !== 'string' || typeof code !== 'number' || code < 400 || code >= 500) {
    return null
  }
  if (type === 'entity.too.large') return { status: 413, message: 'Request body too large' }
  if (type === 'entity.parse.failed') return { status: 400, message: 'Malformed JSON body' }
  return { status: code, message: 'Invalid request body' }
}

/** Query strings can carry search terms (e.g. patient names) — store the path only. */
function pathOnly(url: string): string {
  return url.split('?')[0] ?? url
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const log = getLogger().child({ requestId: req.requestId })

  if (err instanceof AppError) {
    // Only server-side failures belong in the SUPER error inbox; 4xx are expected outcomes.
    if (err.status >= 500) {
      const safe = describeError(err)
      getLoggingService().recordErrorSafe({
        requestId: req.requestId ?? null,
        userId: req.user?.id ?? null,
        code: String(err.code),
        message: safe.message,
        stack: safe.stack,
        path: pathOnly(req.originalUrl),
        method: req.method,
        status: err.status,
      })
    }

    res.status(err.status).json({
      code: err.code,
      message: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
    })
    return
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      code: ErrorCodes.VALIDATION_ERROR,
      message: 'Validation failed',
      details: err.flatten(),
    })
    return
  }

  const clientError = bodyParserClientError(err)
  if (clientError) {
    res.status(clientError.status).json({
      code: ErrorCodes.VALIDATION_ERROR,
      message: clientError.message,
    })
    return
  }

  const safe = describeError(err)
  log.error({ err: safe }, 'unhandled error')

  getLoggingService().recordErrorSafe({
    requestId: req.requestId ?? null,
    userId: req.user?.id ?? null,
    code: ErrorCodes.INTERNAL_ERROR,
    message: safe.message,
    stack: safe.stack,
    path: pathOnly(req.originalUrl),
    method: req.method,
    status: 500,
  })

  res.status(500).json({
    code: ErrorCodes.INTERNAL_ERROR,
    message: 'Internal server error',
  })
}
