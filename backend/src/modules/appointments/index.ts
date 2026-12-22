import { getActivityLogger } from '../activity-logs/index.js'
import { createAppointmentsController } from './appointments.controller.js'
import { createAppointmentsRepository } from './appointments.repository.js'
import { createAppointmentsRoutes } from './appointments.routes.js'
import { createAppointmentsService } from './appointments.service.js'

export function createAppointmentsModule() {
  const service = createAppointmentsService(
    createAppointmentsRepository(),
    undefined,
    getActivityLogger(),
  )
  return createAppointmentsRoutes(createAppointmentsController(service))
}

/** Scheduled sweep entry point (jobs/appointment-sweep.ts): settles past PENDING visits. */
export function completePastAppointments(): Promise<number> {
  return createAppointmentsService(createAppointmentsRepository()).completePast()
}
