import { getActivityLogger } from '../activity-logs/index.js'
import { createPatientsController } from './patients.controller.js'
import { createPatientsRepository } from './patients.repository.js'
import { createPatientsRoutes } from './patients.routes.js'
import { createPatientsService } from './patients.service.js'

/**
 * Public surface for appointments, which creates a patient with their first appointment: the
 * patient fields' validation, the row mapping and the file-number check run in its transaction.
 */
export { fileNumberTaken, newPatientData } from './patients.repository.js'
export { patientFieldsSchema } from './patients.schema.js'
/** Works and appointments share-lock an active patient before giving them something new. */
export { lockActivePatient } from './patients.lock.js'

/**
 * `settle` settles past pending appointments before stats are read; the router passes the
 * appointments module's `completePastAppointments`, so this module never imports appointments.
 */
export function createPatientsModule(settle: () => Promise<unknown>) {
  const service = createPatientsService(createPatientsRepository(), getActivityLogger(), settle)
  return createPatientsRoutes(createPatientsController(service))
}
