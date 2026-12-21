import { Router } from 'express'

import type { AppConfig } from '../../config/index.js'
import { createAuthenticate } from '../../middleware/authenticate.js'
import { authorize } from '../../middleware/authorize.js'
import { validate } from '../../middleware/validate.js'
import type { LoggingController } from './logging.controller.js'
import { listLogsQuerySchema } from './logging.schema.js'

export function createLoggingRoutes(controller: LoggingController, config: AppConfig): Router {
  const router = Router()
  const authenticate = createAuthenticate(config)

  router.get(
    '/activity-logs',
    authenticate,
    authorize('SUPER'),
    validate({ query: listLogsQuerySchema }),
    controller.listActivity,
  )

  router.get(
    '/error-logs',
    authenticate,
    authorize('SUPER'),
    validate({ query: listLogsQuerySchema }),
    controller.listErrors,
  )

  return router
}
