import { Router } from 'express'

import type { AppConfig } from '../../config/index.js'
import { createAuthenticate } from '../../middleware/authenticate.js'
import { authorize } from '../../middleware/authorize.js'
import { validate } from '../../middleware/validate.js'
import { logIdParamsSchema } from '../_shared/log-filters.schema.js'
import type { ActivityLogsController } from './activity-logs.controller.js'
import { listActivityQuerySchema } from './activity-logs.schema.js'

/** SUPER only — the activity log is the clinic owner's audit trail. */
export function createActivityLogsRoutes(
  controller: ActivityLogsController,
  config: AppConfig,
): Router {
  const router = Router()
  router.use(createAuthenticate(config), authorize('SUPER'))

  router.get('/', validate({ query: listActivityQuerySchema }), controller.list)
  router.get('/stats', controller.stats)
  router.get('/:id', validate({ params: logIdParamsSchema }), controller.getById)

  return router
}
