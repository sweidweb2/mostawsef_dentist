import type { NextFunction, Request, Response } from 'express'

import type { ListPatientsQuery, ListPatientVisitsQuery } from './patients.schema.js'
import type { PatientsService } from './patients.service.js'

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>

export type PatientsController = {
  list: Handler
  getById: Handler
  listVisits: Handler
}

export function createPatientsController(service: PatientsService): PatientsController {
  return {
    async list(req, res, next) {
      try {
        res.status(200).json(await service.list(req.query as unknown as ListPatientsQuery))
      } catch (error) {
        next(error)
      }
    },
    async getById(req, res, next) {
      try {
        res.status(200).json(await service.getById(String(req.params.id)))
      } catch (error) {
        next(error)
      }
    },
    async listVisits(req, res, next) {
      try {
        const query = req.query as unknown as ListPatientVisitsQuery
        res.status(200).json(await service.listVisits(String(req.params.id), query))
      } catch (error) {
        next(error)
      }
    },
  }
}
