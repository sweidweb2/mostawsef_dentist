import type { NextFunction, Request, Response } from 'express'

import type { LogIdParams } from '../_shared/log-filters.schema.js'
import type { ListActivityQuery } from './activity-logs.schema.js'
import type { ActivityLogsService } from './activity-logs.service.js'

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>

export type ActivityLogsController = {
  list: Handler
  stats: Handler
  getById: Handler
}

export function createActivityLogsController(service: ActivityLogsService): ActivityLogsController {
  return {
    async list(req, res, next) {
      try {
        res.status(200).json(await service.list(req.query as unknown as ListActivityQuery))
      } catch (error) {
        next(error)
      }
    },
    async stats(_req, res, next) {
      try {
        res.status(200).json(await service.stats())
      } catch (error) {
        next(error)
      }
    },
    async getById(req, res, next) {
      try {
        const { id } = req.params as unknown as LogIdParams
        res.status(200).json(await service.getById(id))
      } catch (error) {
        next(error)
      }
    },
  }
}
