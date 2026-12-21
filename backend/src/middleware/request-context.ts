import { randomUUID } from 'node:crypto'
import type { RequestHandler } from 'express'

/** Accept a caller's id only when it looks like an id — it is echoed, logged, and stored. */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/

export const requestContext: RequestHandler = (req, res, next) => {
  const headerId = req.header('x-request-id')?.trim()
  const requestId = headerId && REQUEST_ID_PATTERN.test(headerId) ? headerId : randomUUID()

  req.requestId = requestId
  res.setHeader('x-request-id', requestId)
  next()
}
