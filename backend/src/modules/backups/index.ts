import type { AppConfig } from '../../config/index.js'
import { getActivityLogger } from '../activity-logs/index.js'
import { createBackupsController } from './backups.controller.js'
import { createBackupsRepository } from './backups.repository.js'
import { createBackupsRoutes } from './backups.routes.js'
import { createBackupsService } from './backups.service.js'
import { createLocalBackupStorage } from './backups.storage.js'

export function createBackupsModule(config: AppConfig) {
  const storage = config.backupDir ? createLocalBackupStorage(config.backupDir) : null
  const service = createBackupsService(
    createBackupsRepository(),
    storage,
    config.appName,
    getActivityLogger(),
  )
  return createBackupsRoutes(createBackupsController(service), config)
}
