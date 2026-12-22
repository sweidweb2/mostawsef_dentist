import type { NextFunction, Request, Response } from 'express'

import type {
  CreateWorkCategoryBody,
  ListWorkCategoriesQuery,
  UpdateWorkCategoryBody,
} from './work-categories.schema.js'
import type { WorkCategoriesService } from './work-categories.service.js'

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>

export type WorkCategoriesController = {
  list: Handler
  create: Handler
  update: Handler
  remove: Handler
}

export function createWorkCategoriesController(
  service: WorkCategoriesService,
): WorkCategoriesController {
  return {
    async list(req, res, next) {
      try {
        res.status(200).json(await service.list(req.query as unknown as ListWorkCategoriesQuery))
      } catch (error) {
        next(error)
      }
    },
    async create(req, res, next) {
      try {
        res.status(201).json(await service.create(req.body as CreateWorkCategoryBody))
      } catch (error) {
        next(error)
      }
    },
    async update(req, res, next) {
      try {
        const body = req.body as UpdateWorkCategoryBody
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
  }
}
