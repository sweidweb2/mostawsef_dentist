import type { AppConfig } from '../../config/index.js'
import { createLoggingController } from './logging.controller.js'
import { createLoggingRepository } from './logging.repository.js'
import { createLoggingRoutes } from './logging.routes.js'
import { createLoggingService, type LoggingService } from './logging.service.js'

let sharedService: LoggingService | null = null

export function getLoggingService(): LoggingService {
  if (!sharedService) {
    sharedService = createLoggingService(createLoggingRepository())
  }
  return sharedService
}

export function createLoggingModule(config: AppConfig) {
  const service = getLoggingService()
  const controller = createLoggingController(service)
  return createLoggingRoutes(controller, config)
}

export type { LoggingService }
export { createLoggingRepository, createLoggingService }
