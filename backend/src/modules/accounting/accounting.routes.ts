import { Router } from 'express'

import { validate } from '../../middleware/validate.js'
import { idParamsSchema } from '../_shared/fields.schema.js'
import type { AccountingController } from './accounting.controller.js'
import {
  createSettlementBodySchema,
  periodQuerySchema,
  settingsBodySchema,
  settlementsQuerySchema,
  summaryQuerySchema,
  voidSettlementBodySchema,
} from './accounting.schema.js'

/**
 * Clinic accounting — no auth on purpose, like works and appointments: the clinic area of the
 * desktop app is public (single machine; the API listens on 127.0.0.1 only).
 */
export function createAccountingRoutes(controller: AccountingController): Router {
  const router = Router()
  router.get('/summary', validate({ query: summaryQuerySchema }), controller.summary)
  router.get('/period', validate({ query: periodQuerySchema }), controller.period)
  router.get('/settings', controller.getSettings)
  router.put('/settings', validate({ body: settingsBodySchema }), controller.updateSettings)
  router.get('/settlements', validate({ query: settlementsQuerySchema }), controller.settlements)
  router.post(
    '/settlements',
    validate({ body: createSettlementBodySchema }),
    controller.createSettlement,
  )
  router.get('/settlements/:id', validate({ params: idParamsSchema }), controller.getSettlement)
  router.post(
    '/settlements/:id/void',
    validate({ params: idParamsSchema, body: voidSettlementBodySchema }),
    controller.voidSettlement,
  )
  return router
}
