import { getActivityLogger } from '../activity-logs/index.js'
import { createWorkCategoriesController } from './work-categories.controller.js'
import { createWorkCategoriesRepository } from './work-categories.repository.js'
import { createWorkCategoriesRoutes } from './work-categories.routes.js'
import { createWorkCategoriesService } from './work-categories.service.js'

export function createWorkCategoriesModule() {
  const service = createWorkCategoriesService(createWorkCategoriesRepository(), getActivityLogger())
  return createWorkCategoriesRoutes(createWorkCategoriesController(service))
}
