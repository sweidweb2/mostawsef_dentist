import type { RequestHandler } from 'express'

import type { AppConfig } from '../../config/index.js'
import { conflict } from '../../errors/app-error.js'
import { countDataChangesSince, getActivityLogger } from '../activity-logs/index.js'
import { checkUserPassword } from '../auth/index.js'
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
    checkPassword: (userId, password) => checkUserPassword(config, userId, password),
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

/**
 * Whether a restore is replacing the clinic data right now (one API process). Writers outside
 * HTTP — the appointment sweep, which also runs on some reads — wait for the next run then: a
 * change made meanwhile would be in neither the safety backup nor the restored data.
 */
export function isRestoreRunning(): boolean {
  return shared?.service.isRestoring() ?? false
}

/** Start-up: a backup left "Running" by an app that stopped is marked failed right away. */
export function recoverInterruptedBackups(config: AppConfig): Promise<number> {
  return getService(config).failInterrupted()
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
/** Still allowed during a restore: sign-in, the backups area itself, crash reports. */
const ALLOWED_DURING_RESTORE = /^\/(auth|backups|backup-settings|error-logs)(\/|$)/

/**
 * While a restore replaces the data, every other write is refused with a clear message: a change
 * made then would be in neither the safety backup nor the restored data, and would be lost.
 */
export function createRestoreWriteGuard(service: BackupsService): RequestHandler {
  return (req, _res, next) => {
    if (
      service.isRestoring() &&
      !READ_METHODS.has(req.method) &&
      !ALLOWED_DURING_RESTORE.test(req.path)
    ) {
      next(
        conflict(
          'A backup is being restored. Wait a moment, then save again.',
          'RESTORE_IN_PROGRESS',
        ),
      )
      return
    }
    next()
  }
}

export function createBackupsModule(config: AppConfig) {
  const service = getService(config)
  const controller = createBackupsController(service)
  return {
    backups: createBackupsRoutes(controller, config),
    settings: createBackupSettingsRoutes(controller),
    /** Mount before every other v1 route. */
    restoreWriteGuard: createRestoreWriteGuard(service),
  }
}

export type { AutoBackupOutcome } from './backups.service.js'
