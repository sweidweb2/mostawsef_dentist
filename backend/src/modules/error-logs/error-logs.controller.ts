import type { NextFunction, Request, Response } from 'express'

import { unauthorized } from '../../errors/app-error.js'
import type { LogIdParams } from '../_shared/log-filters.schema.js'
import type { ClientErrorBody, ListErrorsQuery, UpdateErrorBody } from './error-logs.schema.js'
import type { ErrorLogsService } from './error-logs.service.js'

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>

export type ErrorLogsController = {
  list: Handler
  stats: Handler
  getById: Handler
  update: Handler
  reportClient: Handler
}

export function createErrorLogsController(service: ErrorLogsService): ErrorLogsController {
  return {
    async list(req, res, next) {
      try {
        res.status(200).json(await service.list(req.query as unknown as ListErrorsQuery))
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
    async update(req, res, next) {
      try {
        if (!req.user) throw unauthorized()
        const { id } = req.params as unknown as LogIdParams
        const { resolved } = req.body as UpdateErrorBody
        res.status(200).json(await service.setResolved(id, resolved, req.user.id))
      } catch (error) {
        next(error)
      }
    },
    async reportClient(req, res, next) {
      try {
        await service.reportClient(req.body as ClientErrorBody)
        res.status(204).end()
      } catch (error) {
        next(error)
      }
    },
  }
}
