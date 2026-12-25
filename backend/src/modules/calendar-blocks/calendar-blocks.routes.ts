import { Router } from 'express'

import { validate } from '../../middleware/validate.js'
import type { CalendarBlocksController } from './calendar-blocks.controller.js'
import {
  calendarBlockIdParamsSchema,
  createCalendarBlockBodySchema,
  deleteCalendarBlockQuerySchema,
  listCalendarBlocksQuerySchema,
  updateCalendarBlockBodySchema,
} from './calendar-blocks.schema.js'

/**
 * Calendar blocks — no auth on purpose, like the appointments: the clinic area of the desktop app
 * is public (single machine; the installed API listens on 127.0.0.1 only).
 */
export function createCalendarBlocksRoutes(controller: CalendarBlocksController): Router {
  const router = Router()

  router.get('/', validate({ query: listCalendarBlocksQuerySchema }), controller.list)
  router.post('/', validate({ body: createCalendarBlockBodySchema }), controller.create)
  router.patch(
    '/:id',
    validate({ params: calendarBlockIdParamsSchema, body: updateCalendarBlockBodySchema }),
    controller.update,
  )
  router.delete(
    '/:id',
    validate({ params: calendarBlockIdParamsSchema, query: deleteCalendarBlockQuerySchema }),
    controller.remove,
  )

  return router
}
