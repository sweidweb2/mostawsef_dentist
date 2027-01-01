import type { Response } from 'express'

import type { Req } from '../../middleware/validate.js'
import type { IdParams } from '../_shared/fields.schema.js'
import type {
  ListPatientsQuery,
  ListPatientVisitsQuery,
  UpdatePatientBody,
} from './patients.schema.js'
import type { PatientsService } from './patients.service.js'

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createPatientsController(service: PatientsService) {
  return {
    async list(req: Req<{ query: ListPatientsQuery }>, res: Response) {
      res.status(200).json(await service.list(req.query))
    },
    async getById(req: Req<{ params: IdParams }>, res: Response) {
      res.status(200).json(await service.getById(req.params.id))
    },
    async listVisits(req: Req<{ params: IdParams; query: ListPatientVisitsQuery }>, res: Response) {
      res.status(200).json(await service.listVisits(req.params.id, req.query))
    },
    async update(req: Req<{ params: IdParams; body: UpdatePatientBody }>, res: Response) {
      res.status(200).json(await service.update(req.params.id, req.body))
    },
    async remove(req: Req<{ params: IdParams }>, res: Response) {
      await service.remove(req.params.id)
      res.status(204).end()
    },
  }
}

export type PatientsController = ReturnType<typeof createPatientsController>
