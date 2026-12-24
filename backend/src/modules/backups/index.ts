import type { AppConfig } from '../../config/index.js'
import { countDataChangesSince, getActivityLogger } from '../activity-logs/index.js'
import { reportError } from '../error-logs/index.js'
import { createBackupsController } from './backups.controller.js'
import { createBackupsRepository } from './backups.repository.js'
import { createBackupSettingsRoutes, createBackupsRoutes } from './backups.routes.js'
import {
  type AutoBackupOutcome,
  type BackupsService,
  createBackupsService,
} from './backups.service.js'
import { createLocalBackupStorage } from './backups.storage.js'
import type { AutoBackupTrigger } from './backups.types.js'

/**
 * One service per config (i.e. per process in production): it holds the "one backup at a time"
 * slot that the routes and the jobs share.
 */
let shared: { config: AppConfig; service: BackupsService } | null = null

function getService(config: AppConfig): BackupsService {
  if (shared?.config === config) return shared.service
  const service = createBackupsService({
    repository: createBackupsRepository(),
    storage: config.backupDir ? createLocalBackupStorage(config.backupDir) : null,
    appName: config.appName,
    settingsEditable: config.backupSettingsEditable,
    activity: getActivityLogger(),
    countChangesSince: countDataChangesSince,
    reportError: (error, meta) => reportError(error, { source: 'API', meta }),
  })
  shared = { config, service }
  return service
}

/** Automatic backup for the jobs (at start, daily). See backups.policy for when it runs. */
export function runAutomaticBackup(
  config: AppConfig,
  trigger: AutoBackupTrigger,
): Promise<AutoBackupOutcome> {
  return getService(config).runAutomatic(trigger)
}

export function createBackupsModule(config: AppConfig) {
  const controller = createBackupsController(getService(config))
  return {
    backups: createBackupsRoutes(controller, config),
    settings: createBackupSettingsRoutes(controller),
  }
}

export type { AutoBackupOutcome } from './backups.service.js'
