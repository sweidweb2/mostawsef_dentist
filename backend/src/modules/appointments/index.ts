import { createAppointmentsController } from './appointments.controller.js'
import { createAppointmentsRepository } from './appointments.repository.js'
import { createAppointmentsRoutes } from './appointments.routes.js'
import { createAppointmentsService } from './appointments.service.js'

export function createAppointmentsModule() {
  const service = createAppointmentsService(createAppointmentsRepository())
  return createAppointmentsRoutes(createAppointmentsController(service))
}
