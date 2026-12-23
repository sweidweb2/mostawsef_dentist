import { getActivityLogger } from '../activity-logs/index.js'
import { createVisitsController } from './visits.controller.js'
import { createVisitsRepository } from './visits.repository.js'
import { createVisitsRoutes } from './visits.routes.js'
import { createVisitsService } from './visits.service.js'

export function createVisitsModule() {
  const service = createVisitsService(createVisitsRepository(), getActivityLogger())
  return createVisitsRoutes(createVisitsController(service))
}
