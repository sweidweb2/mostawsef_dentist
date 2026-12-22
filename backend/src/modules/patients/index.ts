import { createPatientsController } from './patients.controller.js'
import { createPatientsRepository } from './patients.repository.js'
import { createPatientsRoutes } from './patients.routes.js'
import { createPatientsService } from './patients.service.js'

export function createPatientsModule() {
  const service = createPatientsService(createPatientsRepository())
  return createPatientsRoutes(createPatientsController(service))
}
