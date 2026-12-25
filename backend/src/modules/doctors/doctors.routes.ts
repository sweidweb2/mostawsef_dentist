import { Router } from 'express'

import { validate } from '../../middleware/validate.js'
import type { DoctorsController } from './doctors.controller.js'
import {
  createDoctorBodySchema,
  doctorIdParamsSchema,
  doctorStatsQuerySchema,
  listDoctorsQuerySchema,
  updateDoctorBodySchema,
} from './doctors.schema.js'

/**
 * Clinic doctors — no auth on purpose, like appointments: the clinic area of the desktop app is
 * public (single machine; the installed API listens on 127.0.0.1 only).
 */
export function createDoctorsRoutes(controller: DoctorsController): Router {
  const router = Router()

  router.get('/stats', validate({ query: doctorStatsQuerySchema }), controller.monthStats)
  router.get('/', validate({ query: listDoctorsQuerySchema }), controller.list)
  router.post('/', validate({ body: createDoctorBodySchema }), controller.create)
  router.patch(
    '/:id',
    validate({ params: doctorIdParamsSchema, body: updateDoctorBodySchema }),
    controller.update,
  )
  router.get(
    '/:id/work-stats',
    validate({ params: doctorIdParamsSchema, query: doctorStatsQuerySchema }),
    controller.workStats,
  )
  router.get('/:id/upcoming', validate({ params: doctorIdParamsSchema }), controller.upcoming)
  router.delete('/:id', validate({ params: doctorIdParamsSchema }), controller.remove)

  return router
}
