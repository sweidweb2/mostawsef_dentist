import { Router } from 'express'

import type { AppConfig } from '../../config/index.js'
import { createAuthenticate } from '../../middleware/authenticate.js'
import { authorize } from '../../middleware/authorize.js'
import { createClientErrorRateLimiter } from '../../middleware/rate-limit.js'
import { validate } from '../../middleware/validate.js'
import { logIdParamsSchema } from '../_shared/log-filters.schema.js'
import type { ErrorLogsController } from './error-logs.controller.js'
import {
  clientErrorBodySchema,
  listErrorsQuerySchema,
  updateErrorBodySchema,
} from './error-logs.schema.js'

export function createErrorLogsRoutes(controller: ErrorLogsController, config: AppConfig): Router {
  const router = Router()

  // Public on purpose: the clinic area has no sign-in and its crashes must be reported too.
  // Strictly rate-limited and size-capped (see clientErrorBodySchema).
  router.post(
    '/client',
    createClientErrorRateLimiter(config),
    validate({ body: clientErrorBodySchema }),
    controller.reportClient,
  )

  const superOnly = [createAuthenticate(config), authorize('SUPER')]
  router.get('/', ...superOnly, validate({ query: listErrorsQuerySchema }), controller.list)
  router.get('/stats', ...superOnly, controller.stats)
  router.get('/:id', ...superOnly, validate({ params: logIdParamsSchema }), controller.getById)
  router.patch(
    '/:id',
    ...superOnly,
    validate({ params: logIdParamsSchema, body: updateErrorBodySchema }),
    controller.update,
  )

  return router
}
