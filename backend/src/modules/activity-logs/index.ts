import type { AppConfig } from '../../config/index.js'
import { createActivityLogsController } from './activity-logs.controller.js'
import { createActivityLogsRepository } from './activity-logs.repository.js'
import { createActivityLogsRoutes } from './activity-logs.routes.js'
import { type ActivityLogsService, createActivityLogsService } from './activity-logs.service.js'
import type { ActivityEvent, ActivityLogger } from './activity-logs.types.js'

/**
 * Activity engine — public surface of this module. Every module writes its audit trail through
 * `getActivityLogger()` (injected into its service) or `logActivity()`; nothing else touches
 * `activity_logs`.
 */
let shared: ActivityLogsService | null = null

function getService(): ActivityLogsService {
  shared ??= createActivityLogsService(createActivityLogsRepository())
  return shared
}

export function getActivityLogger(): ActivityLogger {
  return getService()
}

/** Shortcut for code without an injected logger. Never throws. */
export function logActivity(event: ActivityEvent): Promise<void> {
  return getService().record(event)
}

export function pruneActivityLogs(days: number): Promise<number> {
  return getService().pruneOlderThan(days)
}

/** Clinic data changes recorded after `since` (see the service). */
export function countDataChangesSince(since: Date): Promise<number> {
  return getService().countDataChangesSince(since)
}

export function createActivityLogsModule(config: AppConfig) {
  return createActivityLogsRoutes(createActivityLogsController(getService()), config)
}

export type { ActivityAction, ActivityEvent, ActivityLogger } from './activity-logs.types.js'
export { ActivityActions, recordAll } from './activity-logs.types.js'
