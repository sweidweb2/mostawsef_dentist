import type { Response } from 'express'

import type { Req } from '../../middleware/validate.js'
import type { IdParams } from '../_shared/fields.schema.js'
import type {
  CreateWorkCategoryBody,
  ListWorkCategoriesQuery,
  UpdateWorkCategoryBody,
} from './work-categories.schema.js'
import type { WorkCategoriesService } from './work-categories.service.js'

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createWorkCategoriesController(service: WorkCategoriesService) {
  return {
    async list(req: Req<{ query: ListWorkCategoriesQuery }>, res: Response) {
      res.status(200).json(await service.list(req.query))
    },
    async create(req: Req<{ body: CreateWorkCategoryBody }>, res: Response) {
      res.status(201).json(await service.create(req.body))
    },
    async update(req: Req<{ params: IdParams; body: UpdateWorkCategoryBody }>, res: Response) {
      res.status(200).json(await service.update(req.params.id, req.body))
    },
    async remove(req: Req<{ params: IdParams }>, res: Response) {
      await service.remove(req.params.id)
      res.status(204).end()
    },
  }
}

export type WorkCategoriesController = ReturnType<typeof createWorkCategoriesController>
