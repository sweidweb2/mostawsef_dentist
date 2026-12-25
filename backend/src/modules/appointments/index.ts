import { getActivityLogger } from '../activity-logs/index.js'
import { createAppointmentsController } from './appointments.controller.js'
import { createAppointmentsRepository } from './appointments.repository.js'
import { createAppointmentsRoutes } from './appointments.routes.js'
import { createAppointmentsService } from './appointments.service.js'

export { lockAppointment, type LockedAppointment } from './appointments.lock.js'

export function createAppointmentsModule() {
  const service = createAppointmentsService(
    createAppointmentsRepository(),
    undefined,
    getActivityLogger(),
    completePastAppointments,
  )
  return createAppointmentsRoutes(createAppointmentsController(service))
}

/** The settling service (no activity: the sweep changes statuses only). Created on first use. */
let settler: ReturnType<typeof createAppointmentsService> | null = null
/** The run in progress: callers arriving meanwhile share it instead of sending the same UPDATE. */
let running: Promise<number> | null = null

/**
 * "Past = completed": settles past PENDING visits. Used by the scheduled sweep
 * (jobs/appointment-sweep.ts) and before the reads that show statuses (appointments, patients,
 * doctors). Calls made while a run is in progress get that run's result: a screen that loads
 * several of these reads at once sends one UPDATE, not one per read.
 */
export function completePastAppointments(): Promise<number> {
  if (!running) {
    settler ??= createAppointmentsService(createAppointmentsRepository())
    running = settler.completePast().finally(() => {
      running = null
    })
  }
  return running
}
