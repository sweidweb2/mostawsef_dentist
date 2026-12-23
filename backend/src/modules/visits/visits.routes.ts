import { Router } from 'express'

import { validate } from '../../middleware/validate.js'
import type { VisitsController } from './visits.controller.js'
import {
  appointmentIdParamsSchema,
  createVisitBodySchema,
  visitParamsSchema,
} from './visits.schema.js'

/**
 * Works of an appointment, mounted at `/appointments/:id/visits` (`mergeParams` reads `:id`).
 * No auth on purpose, like appointments and works: the clinic area of the desktop app is public.
 */
export function createVisitsRoutes(controller: VisitsController): Router {
  const router = Router({ mergeParams: true })

  router.get('/', validate({ params: appointmentIdParamsSchema }), controller.list)
  router.post(
    '/',
    validate({ params: appointmentIdParamsSchema, body: createVisitBodySchema }),
    controller.create,
  )
  router.delete('/:workId', validate({ params: visitParamsSchema }), controller.remove)

  return router
}
