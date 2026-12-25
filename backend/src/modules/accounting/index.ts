import { getActivityLogger } from '../activity-logs/index.js'
import { createAccountingController } from './accounting.controller.js'
import { createAccountingRepository } from './accounting.repository.js'
import { createAccountingRoutes } from './accounting.routes.js'
import { createAccountingService } from './accounting.service.js'

export function createAccountingModule() {
  const service = createAccountingService(createAccountingRepository(), getActivityLogger())
  return createAccountingRoutes(createAccountingController(service))
}
