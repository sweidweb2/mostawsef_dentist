import { Router } from 'express'

import type { AppConfig } from '../../config/index.js'
import { createAuthenticate } from '../../middleware/authenticate.js'
import { authorize } from '../../middleware/authorize.js'
import { validate } from '../../middleware/validate.js'
import type { BackupsController } from './backups.controller.js'
import {
  backupIdParamsSchema,
  createBackupBodySchema,
  listBackupsQuerySchema,
} from './backups.schema.js'

/** The clinic owner's backups (SUPER only): every file holds the whole database. */
export function createBackupsRoutes(controller: BackupsController, config: AppConfig): Router {
  const router = Router()
  router.use(createAuthenticate(config), authorize('SUPER'))

  router.get('/', validate({ query: listBackupsQuerySchema }), controller.list)
  router.get('/stats', controller.stats)
  router.post('/', validate({ body: createBackupBodySchema }), controller.create)
  router.post('/:id/rerun', validate({ params: backupIdParamsSchema }), controller.rerun)
  router.get('/:id/download', validate({ params: backupIdParamsSchema }), controller.download)
  router.delete('/:id', validate({ params: backupIdParamsSchema }), controller.remove)

  return router
}
