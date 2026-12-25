import { getActivityLogger } from '../activity-logs/index.js'
import { createCalendarBlocksController } from './calendar-blocks.controller.js'
import { createCalendarBlocksRepository } from './calendar-blocks.repository.js'
import { createCalendarBlocksRoutes } from './calendar-blocks.routes.js'
import { createCalendarBlocksService } from './calendar-blocks.service.js'

export function createCalendarBlocksModule() {
  const service = createCalendarBlocksService(createCalendarBlocksRepository(), getActivityLogger())
  return createCalendarBlocksRoutes(createCalendarBlocksController(service))
}
