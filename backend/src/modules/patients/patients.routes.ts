import { Router } from 'express'

import { validate } from '../../middleware/validate.js'
import type { PatientsController } from './patients.controller.js'
import {
  listPatientsQuerySchema,
  listPatientVisitsQuerySchema,
  patientIdParamsSchema,
  updatePatientBodySchema,
} from './patients.schema.js'

/**
 * Clinic patients (read, correct, delete; created from the appointment form) — no auth on purpose, like appointments: the clinic area of the
 * desktop app is public (single machine; the installed API listens on 127.0.0.1 only).
 */
export function createPatientsRoutes(controller: PatientsController): Router {
  const router = Router()

  router.get('/', validate({ query: listPatientsQuerySchema }), controller.list)
  router.get('/:id', validate({ params: patientIdParamsSchema }), controller.getById)
  router.patch(
    '/:id',
    validate({ params: patientIdParamsSchema, body: updatePatientBodySchema }),
    controller.update,
  )
  router.delete('/:id', validate({ params: patientIdParamsSchema }), controller.remove)
  router.get(
    '/:id/appointments',
    validate({ params: patientIdParamsSchema, query: listPatientVisitsQuerySchema }),
    controller.listVisits,
  )

  return router
}
