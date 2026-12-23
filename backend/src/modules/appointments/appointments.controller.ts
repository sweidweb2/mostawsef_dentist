import type { Response } from 'express'

import type { Req } from '../../middleware/validate.js'
import type { IdParams } from '../_shared/fields.schema.js'
import type {
  CreateAppointmentBody,
  ListAppointmentsQuery,
  PatientOptionsQuery,
  UpdateAppointmentBody,
} from './appointments.schema.js'
import type { AppointmentsService } from './appointments.service.js'

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createAppointmentsController(service: AppointmentsService) {
  return {
    async list(req: Req<{ query: ListAppointmentsQuery }>, res: Response) {
      res.status(200).json({ data: await service.list(req.query) })
    },
    async create(req: Req<{ body: CreateAppointmentBody }>, res: Response) {
      res.status(201).json(await service.create(req.body))
    },
    async update(req: Req<{ params: IdParams; body: UpdateAppointmentBody }>, res: Response) {
      res.status(200).json(await service.update(req.params.id, req.body))
    },
    async patientOptions(req: Req<{ query: PatientOptionsQuery }>, res: Response) {
      res.status(200).json({ data: await service.patientOptions(req.query.search) })
    },
    async doctorOptions(_req: Req, res: Response) {
      res.status(200).json({ data: await service.doctorOptions() })
    },
    async remove(req: Req<{ params: IdParams }>, res: Response) {
      await service.remove(req.params.id)
      res.status(204).end()
    },
  }
}

export type AppointmentsController = ReturnType<typeof createAppointmentsController>
