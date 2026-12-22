import type { ErrorRequestHandler, Request, RequestHandler } from 'express'
import { ZodError } from 'zod'

import { pathOnly } from '../middleware/request-context.js'
import { reportError } from '../modules/error-logs/index.js'
import { AppError } from './app-error.js'
import { ErrorCodes } from './error-codes.js'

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

/** Request facts passed explicitly: errors raised before the request context is bound. */
function requestFacts(req: Request) {
  return {
    requestId: req.requestId ?? null,
    userId: req.user?.id ?? null,
    path: pathOnly(req.originalUrl),
    method: req.method,
  }
}

/**
 * Maps errors to HTTP. Every server-side failure (5xx) goes to the system-error engine, which
 * logs it once and stores it for the SUPER "System errors" page; 4xx are expected outcomes.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    if (err.status >= 500) {
      void reportError(err, { ...requestFacts(req), source: 'API' })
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

  void reportError(err, {
    ...requestFacts(req),
    source: 'API',
    code: ErrorCodes.INTERNAL_ERROR,
    status: 500,
  })

  res.status(500).json({
    code: ErrorCodes.INTERNAL_ERROR,
    message: 'Internal server error',
  })
}
