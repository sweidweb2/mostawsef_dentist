import { Router } from 'express'

import { validate } from '../../middleware/validate.js'
import type { AppointmentsController } from './appointments.controller.js'
import {
  appointmentIdParamsSchema,
  createAppointmentBodySchema,
  listAppointmentsQuerySchema,
  patientOptionsQuerySchema,
  updateAppointmentBodySchema,
} from './appointments.schema.js'

/**
 * Clinic appointments — no auth on purpose: the clinic area of the desktop app is public
 * (single machine; the installed API listens on 127.0.0.1 only).
 */
export function createAppointmentsRoutes(controller: AppointmentsController): Router {
  const router = Router()

  // Picker options for the appointment form (read-only).
  router.get(
    '/lookups/patients',
    validate({ query: patientOptionsQuerySchema }),
    controller.patientOptions,
  )
  router.get('/lookups/doctors', controller.doctorOptions)

  router.get('/', validate({ query: listAppointmentsQuerySchema }), controller.list)
  router.post('/', validate({ body: createAppointmentBodySchema }), controller.create)
  router.patch(
    '/:id',
    validate({ params: appointmentIdParamsSchema, body: updateAppointmentBodySchema }),
    controller.update,
  )
  router.delete('/:id', validate({ params: appointmentIdParamsSchema }), controller.remove)

  return router
}
