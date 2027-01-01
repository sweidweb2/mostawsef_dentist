import { timingSafeEqual } from 'node:crypto'
import { type RequestHandler, Router } from 'express'

import type { AppConfig } from '../../config/index.js'
import { notFound, unauthorized } from '../../errors/app-error.js'
import { createAuthenticate } from '../../middleware/authenticate.js'
import { authorize } from '../../middleware/authorize.js'
import { validate } from '../../middleware/validate.js'
import type { BackupsController } from './backups.controller.js'
import {
  autoBackupBodySchema,
  backupIdParamsSchema,
  backupSettingsBodySchema,
  createBackupBodySchema,
  downloadTokenQuerySchema,
  listBackupsQuerySchema,
  resetDataBodySchema,
  restoreBackupBodySchema,
} from './backups.schema.js'

/** Header the desktop main process sends with its per-launch `INTERNAL_TOKEN`. */
export const INTERNAL_TOKEN_HEADER = 'x-internal-token'

/**
 * Only the Electron main process knows the per-launch internal token (the web page never sees
 * it). No token configured (web / dev server) = the route does not exist.
 */
function requireInternalToken(token: string | undefined): RequestHandler {
  const expected = token ? Buffer.from(token) : null
  return (req, _res, next) => {
    if (!expected) {
      next(notFound('Route not found'))
      return
    }
    const given = Buffer.from(req.get(INTERNAL_TOKEN_HEADER) ?? '')
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      next(unauthorized('Internal token required'))
      return
    }
    next()
  }
}

/**
 * `/backups`: the clinic owner's backups (SUPER only — every file holds the whole database),
 * the data reset (`/backups/reset`, a safety backup first), plus `/backups/auto` for the desktop
 * shell.
 */
export function createBackupsRoutes(controller: BackupsController, config: AppConfig): Router {
  const router = Router()

  router.post(
    '/auto',
    requireInternalToken(config.internalToken),
    validate({ body: autoBackupBodySchema }),
    controller.runAutomatic,
  )

  // The single-use download link (made by a SUPER below) is its own proof: the browser opens it
  // directly, so the file streams to disk instead of into the page's memory.
  router.get(
    '/:id/file',
    validate({ params: backupIdParamsSchema, query: downloadTokenQuerySchema }),
    controller.downloadByToken,
  )

  const superOnly = Router()
  superOnly.use(createAuthenticate(config), authorize('SUPER'))
  superOnly.get('/', validate({ query: listBackupsQuerySchema }), controller.list)
  superOnly.get('/stats', controller.stats)
  superOnly.post('/', validate({ body: createBackupBodySchema }), controller.create)
  superOnly.post('/reset', validate({ body: resetDataBodySchema }), controller.resetData)
  superOnly.post('/:id/rerun', validate({ params: backupIdParamsSchema }), controller.rerun)
  superOnly.post(
    '/:id/restore',
    validate({ params: backupIdParamsSchema, body: restoreBackupBodySchema }),
    controller.restore,
  )
  superOnly.get('/:id/download', validate({ params: backupIdParamsSchema }), controller.download)
  superOnly.post(
    '/:id/download-link',
    validate({ params: backupIdParamsSchema }),
    controller.createDownloadLink,
  )
  superOnly.delete('/:id', validate({ params: backupIdParamsSchema }), controller.remove)
  router.use(superOnly)

  return router
}

/**
 * `/backup-settings`: where backups go and the automatic rules — part of the clinic Settings,
 * so sign-in free like every clinic route (the desktop API only answers its own window). Saving
 * is refused outside the desktop app / development (see `backupSettingsEditable`).
 */
export function createBackupSettingsRoutes(controller: BackupsController): Router {
  const router = Router()
  router.get('/', controller.getSettings)
  router.put('/', validate({ body: backupSettingsBodySchema }), controller.updateSettings)
  return router
}
