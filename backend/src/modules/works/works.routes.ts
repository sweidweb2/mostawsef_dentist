import { Router } from 'express'

import { validate } from '../../middleware/validate.js'
import type { WorksController } from './works.controller.js'
import {
  createPaymentBodySchema,
  createWorkBodySchema,
  deleteWorkQuerySchema,
  listPaymentsQuerySchema,
  listWorksQuerySchema,
  patientTeethQuerySchema,
  paymentIdParamsSchema,
  toothHistoryQuerySchema,
  updatePaymentBodySchema,
  updateWorkBodySchema,
  workIdParamsSchema,
} from './works.schema.js'

/**
 * Clinic works and their payments — no auth on purpose, like appointments and doctors: the
 * clinic area of the desktop app is public (single machine; the installed API listens on
 * 127.0.0.1 only and requires the app window's access cookie).
 */
export function createWorksRoutes(controller: WorksController): Router {
  const router = Router()

  router.get('/', validate({ query: listWorksQuerySchema }), controller.list)
  router.post('/', validate({ body: createWorkBodySchema }), controller.create)
  // Before `/:id`: a patient's treated teeth, and one tooth's history.
  router.get('/teeth', validate({ query: patientTeethQuerySchema }), controller.patientTeeth)
  router.get(
    '/teeth/history',
    validate({ query: toothHistoryQuerySchema }),
    controller.toothHistory,
  )
  router.get('/:id', validate({ params: workIdParamsSchema }), controller.getById)
  router.patch(
    '/:id',
    validate({ params: workIdParamsSchema, body: updateWorkBodySchema }),
    controller.update,
  )
  router.delete(
    '/:id',
    validate({ params: workIdParamsSchema, query: deleteWorkQuerySchema }),
    controller.remove,
  )

  router.get('/:id/timeline', validate({ params: workIdParamsSchema }), controller.timeline)
  router.get(
    '/:id/payments',
    validate({ params: workIdParamsSchema, query: listPaymentsQuerySchema }),
    controller.listPayments,
  )
  router.post(
    '/:id/payments',
    validate({ params: workIdParamsSchema, body: createPaymentBodySchema }),
    controller.createPayment,
  )
  router.patch(
    '/:id/payments/:paymentId',
    validate({ params: paymentIdParamsSchema, body: updatePaymentBodySchema }),
    controller.updatePayment,
  )
  router.delete(
    '/:id/payments/:paymentId',
    validate({ params: paymentIdParamsSchema }),
    controller.removePayment,
  )

  return router
}
