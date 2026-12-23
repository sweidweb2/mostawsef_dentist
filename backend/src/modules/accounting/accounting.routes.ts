import { Router } from 'express'

import { validate } from '../../middleware/validate.js'
import type { AccountingController } from './accounting.controller.js'
import { periodQuerySchema, summaryQuerySchema } from './accounting.schema.js'

/**
 * Clinic accounting (read-only) — no auth on purpose, like works and appointments: the clinic
 * area of the desktop app is public (single machine; the API listens on 127.0.0.1 only).
 */
export function createAccountingRoutes(controller: AccountingController): Router {
  const router = Router()
  router.get('/summary', validate({ query: summaryQuerySchema }), controller.summary)
  router.get('/period', validate({ query: periodQuerySchema }), controller.period)
  return router
}
