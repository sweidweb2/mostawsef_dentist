import type { Response } from 'express'

import type { Req } from '../../middleware/validate.js'
import type { LogIdParams } from '../_shared/log-filters.schema.js'
import type { ListActivityQuery } from './activity-logs.schema.js'
import type { ActivityLogsService } from './activity-logs.service.js'

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createActivityLogsController(service: ActivityLogsService) {
  return {
    async list(req: Req<{ query: ListActivityQuery }>, res: Response) {
      res.status(200).json(await service.list(req.query))
    },
    async stats(_req: Req, res: Response) {
      res.status(200).json(await service.stats())
    },
    async getById(req: Req<{ params: LogIdParams }>, res: Response) {
      res.status(200).json(await service.getById(req.params.id))
    },
  }
}

export type ActivityLogsController = ReturnType<typeof createActivityLogsController>
