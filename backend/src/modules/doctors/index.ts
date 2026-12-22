import { getActivityLogger } from '../activity-logs/index.js'
import { createDoctorsController } from './doctors.controller.js'
import { createDoctorsRepository } from './doctors.repository.js'
import { createDoctorsRoutes } from './doctors.routes.js'
import { createDoctorsService } from './doctors.service.js'

export function createDoctorsModule() {
  const service = createDoctorsService(createDoctorsRepository(), getActivityLogger())
  return createDoctorsRoutes(createDoctorsController(service))
}
