import type { Response } from 'express'

import type { Req } from '../../middleware/validate.js'
import type { AppointmentIdParams, CreateVisitBody, VisitParams } from './visits.schema.js'
import type { VisitsService } from './visits.service.js'

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createVisitsController(service: VisitsService) {
  return {
    async list(req: Req<{ params: AppointmentIdParams }>, res: Response) {
      res.status(200).json(await service.list(req.params.id))
    },
    async create(req: Req<{ params: AppointmentIdParams; body: CreateVisitBody }>, res: Response) {
      res.status(201).json(await service.create(req.params.id, req.body))
    },
    async remove(req: Req<{ params: VisitParams }>, res: Response) {
      await service.remove(req.params.id, req.params.workId)
      res.status(204).end()
    },
  }
}

export type VisitsController = ReturnType<typeof createVisitsController>
