import type { AppConfig } from '../../config/index.js'
import { getActivityLogger } from '../activity-logs/index.js'
import { createErrorLogsController } from './error-logs.controller.js'
import { createErrorLogsRepository } from './error-logs.repository.js'
import { createErrorLogsRoutes } from './error-logs.routes.js'
import { createErrorLogsService, type ErrorLogsService } from './error-logs.service.js'
import type { ErrorReport, ErrorReporter } from './error-logs.types.js'

/**
 * System-error engine — public surface of this module. The error middleware, the process
 * crash handlers and background jobs report through `reportError()`; nothing else touches
 * `error_logs`.
 */
let shared: ErrorLogsService | null = null

function getService(): ErrorLogsService {
  shared ??= createErrorLogsService(createErrorLogsRepository(), getActivityLogger())
  return shared
}

export function getErrorReporter(): ErrorReporter {
  return getService()
}

/** Logs + stores an unexpected failure. Never throws. */
export function reportError(error: unknown, report?: ErrorReport): Promise<void> {
  return getService().report(error, report)
}

export function pruneErrorLogs(days: number): Promise<number> {
  return getService().pruneOlderThan(days)
}

export function createErrorLogsModule(config: AppConfig) {
  return createErrorLogsRoutes(createErrorLogsController(getService()), config)
}

export type { ErrorReport, ErrorReporter, ErrorSeverity, ErrorSource } from './error-logs.types.js'
