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

  // Everything else is the clinic owner's monitoring view.
  const superOnly = Router()
  superOnly.use(createAuthenticate(config), authorize('SUPER'))
  superOnly.get('/', validate({ query: listErrorsQuerySchema }), controller.list)
  superOnly.get('/stats', controller.stats)
  superOnly.get('/:id', validate({ params: logIdParamsSchema }), controller.getById)
  superOnly.patch(
    '/:id',
    validate({ params: logIdParamsSchema, body: updateErrorBodySchema }),
    controller.update,
  )
  router.use(superOnly)

  return router
}
