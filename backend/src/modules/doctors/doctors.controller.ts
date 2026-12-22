import type { NextFunction, Request, Response } from 'express'

import type {
  CreateDoctorBody,
  DoctorStatsQuery,
  ListDoctorsQuery,
  UpdateDoctorBody,
} from './doctors.schema.js'
import type { DoctorsService } from './doctors.service.js'

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>

export type DoctorsController = {
  list: Handler
  create: Handler
  update: Handler
  remove: Handler
  monthStats: Handler
}

export function createDoctorsController(service: DoctorsService): DoctorsController {
  return {
    async list(req, res, next) {
      try {
        res.status(200).json(await service.list(req.query as unknown as ListDoctorsQuery))
      } catch (error) {
        next(error)
      }
    },
    async create(req, res, next) {
      try {
        res.status(201).json(await service.create(req.body as CreateDoctorBody))
      } catch (error) {
        next(error)
      }
    },
    async update(req, res, next) {
      try {
        const body = req.body as UpdateDoctorBody
        res.status(200).json(await service.update(String(req.params.id), body))
      } catch (error) {
        next(error)
      }
    },
    async remove(req, res, next) {
      try {
        await service.remove(String(req.params.id))
        res.status(204).end()
      } catch (error) {
        next(error)
      }
    },
    async monthStats(req, res, next) {
      try {
        res.status(200).json(await service.monthStats(req.query as unknown as DoctorStatsQuery))
      } catch (error) {
        next(error)
      }
    },
  }
}
