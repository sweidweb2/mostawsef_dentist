import type { Response } from 'express'

import type { Req } from '../../middleware/validate.js'
import type { IdParams } from '../_shared/fields.schema.js'
import type {
  CreateDoctorBody,
  DoctorStatsQuery,
  ListDoctorsQuery,
  UpdateDoctorBody,
} from './doctors.schema.js'
import type { DoctorsService } from './doctors.service.js'

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createDoctorsController(service: DoctorsService) {
  return {
    async list(req: Req<{ query: ListDoctorsQuery }>, res: Response) {
      res.status(200).json(await service.list(req.query))
    },
    async create(req: Req<{ body: CreateDoctorBody }>, res: Response) {
      res.status(201).json(await service.create(req.body))
    },
    async update(req: Req<{ params: IdParams; body: UpdateDoctorBody }>, res: Response) {
      res.status(200).json(await service.update(req.params.id, req.body))
    },
    async remove(req: Req<{ params: IdParams }>, res: Response) {
      await service.remove(req.params.id)
      res.status(204).end()
    },
    async upcoming(req: Req<{ params: IdParams }>, res: Response) {
      res.status(200).json(await service.upcoming(req.params.id))
    },
    async monthStats(req: Req<{ query: DoctorStatsQuery }>, res: Response) {
      res.status(200).json(await service.monthStats(req.query))
    },
    async workStats(req: Req<{ params: IdParams; query: DoctorStatsQuery }>, res: Response) {
      res.status(200).json(await service.workStats(req.params.id, req.query))
    },
  }
}

export type DoctorsController = ReturnType<typeof createDoctorsController>
