import { getActivityLogger } from '../activity-logs/index.js'
import { createWorksController } from './works.controller.js'
import { createWorksRepository } from './works.repository.js'
import { createWorksRoutes } from './works.routes.js'
import { createWorksService } from './works.service.js'

export function createWorksModule() {
  const service = createWorksService(createWorksRepository(), getActivityLogger())
  return createWorksRoutes(createWorksController(service))
}
