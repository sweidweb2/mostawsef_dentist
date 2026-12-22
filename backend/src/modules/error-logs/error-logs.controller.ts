import type { Response } from 'express'

import { unauthorized } from '../../errors/app-error.js'
import type { Req } from '../../middleware/validate.js'
import type { LogIdParams } from '../_shared/log-filters.schema.js'
import type { ClientErrorBody, ListErrorsQuery, UpdateErrorBody } from './error-logs.schema.js'
import type { ErrorLogsService } from './error-logs.service.js'

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createErrorLogsController(service: ErrorLogsService) {
  return {
    async list(req: Req<{ query: ListErrorsQuery }>, res: Response) {
      res.status(200).json(await service.list(req.query))
    },
    async stats(_req: Req, res: Response) {
      res.status(200).json(await service.stats())
    },
    async getById(req: Req<{ params: LogIdParams }>, res: Response) {
      res.status(200).json(await service.getById(req.params.id))
    },
    async update(req: Req<{ params: LogIdParams; body: UpdateErrorBody }>, res: Response) {
      if (!req.user) throw unauthorized()
      res.status(200).json(await service.setResolved(req.params.id, req.body.resolved, req.user.id))
    },
    async reportClient(req: Req<{ body: ClientErrorBody }>, res: Response) {
      await service.reportClient(req.body)
      res.status(204).end()
    },
  }
}

export type ErrorLogsController = ReturnType<typeof createErrorLogsController>
