import { getActivityLogger } from '../activity-logs/index.js'
import { createDoctorsController } from './doctors.controller.js'
import { createDoctorsRepository } from './doctors.repository.js'
import { createDoctorsRoutes } from './doctors.routes.js'
import { createDoctorsService } from './doctors.service.js'

export { lockActiveDoctor } from './doctors.lock.js'

/**
 * `settle` settles past pending appointments before stats are read; the router passes the
 * appointments module's `completePastAppointments`, so this module never imports appointments.
 */
export function createDoctorsModule(settle: () => Promise<unknown>) {
  const service = createDoctorsService(createDoctorsRepository(), getActivityLogger(), settle)
  return createDoctorsRoutes(createDoctorsController(service))
}
