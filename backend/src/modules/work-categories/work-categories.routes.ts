import { Router } from 'express'

import { validate } from '../../middleware/validate.js'
import type { WorkCategoriesController } from './work-categories.controller.js'
import {
  createWorkCategoryBodySchema,
  listWorkCategoriesQuerySchema,
  updateWorkCategoryBodySchema,
  workCategoryIdParamsSchema,
} from './work-categories.schema.js'

/**
 * Clinic price list — no auth on purpose, like doctors and appointments: the clinic area of the
 * desktop app is public (single machine; the installed API listens on 127.0.0.1 only).
 */
export function createWorkCategoriesRoutes(controller: WorkCategoriesController): Router {
  const router = Router()

  router.get('/', validate({ query: listWorkCategoriesQuerySchema }), controller.list)
  router.post('/', validate({ body: createWorkCategoryBodySchema }), controller.create)
  router.patch(
    '/:id',
    validate({ params: workCategoryIdParamsSchema, body: updateWorkCategoryBodySchema }),
    controller.update,
  )
  router.delete('/:id', validate({ params: workCategoryIdParamsSchema }), controller.remove)

  return router
}
