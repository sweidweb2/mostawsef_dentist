import { toPage } from '../../../../shared/src/page.js'
import { conflict, notFound, validationError } from '../../errors/app-error.js'
import {
  type ActivityAction,
  ActivityActions,
  type ActivityLogger,
} from '../activity-logs/index.js'
import type { WorkCategoriesRepository } from './work-categories.repository.js'
import type {
  CreateWorkCategoryBody,
  ListWorkCategoriesQuery,
  UpdateWorkCategoryBody,
} from './work-categories.schema.js'
import type { WorkCategoriesPage, WorkCategory } from './work-categories.types.js'

export type WorkCategoriesService = {
  list: (query: ListWorkCategoriesQuery) => Promise<WorkCategoriesPage>
  create: (input: CreateWorkCategoryBody) => Promise<WorkCategory>
  update: (id: string, input: UpdateWorkCategoryBody) => Promise<WorkCategory>
  remove: (id: string) => Promise<void>
}

const categoryNotFound = () => notFound('Work category not found', 'WORK_CATEGORY_NOT_FOUND')
const nameTaken = () =>
  conflict('A work category with this name already exists', 'WORK_CATEGORY_NAME_TAKEN')

export function createWorkCategoriesService(
  repository: WorkCategoriesRepository,
  /** Activity engine (omitted in unit tests). */
  activity?: ActivityLogger,
): WorkCategoriesService {
  const audit = (action: ActivityAction, id: string) =>
    activity?.record({ action, entity: 'work-category', entityId: id })

  return {
    async list(query) {
      const { items, total } = await repository.findPage(query.page, query.limit)
      return toPage(items, total, query)
    },

    async create(input) {
      const created = await repository.create({
        name: input.name,
        price: input.price,
        isActive: input.isActive ?? true,
        toothSelection: input.toothSelection ?? 'NONE',
        quantityMode: input.quantityMode ?? 'MANUAL',
        chartColor: input.chartColor ?? null,
      })
      if (created === 'name-taken') throw nameTaken()
      await audit(ActivityActions.WORK_CATEGORY_CREATE, created.id)
      return created
    },

    async update(id, input) {
      // PER_TOOTH only with REQUIRED, judged on the settings the category will have after the
      // update (one of the two may be left as it is). Existing items are never touched.
      if (input.toothSelection !== undefined || input.quantityMode !== undefined) {
        const current = await repository.findById(id)
        if (!current) throw categoryNotFound()
        const toothSelection = input.toothSelection ?? current.toothSelection
        const quantityMode = input.quantityMode ?? current.quantityMode
        if (quantityMode === 'PER_TOOTH' && toothSelection !== 'REQUIRED') {
          throw validationError('Per-tooth quantity needs teeth to be required', {
            field: 'quantityMode',
          })
        }
      }
      const updated = await repository.update(id, input)
      if (!updated) throw categoryNotFound()
      if (updated === 'name-taken') throw nameTaken()
      await audit(ActivityActions.WORK_CATEGORY_UPDATE, id)
      return updated
    },

    async remove(id) {
      const result = await repository.delete(id)
      if (result === 'not-found') throw categoryNotFound()
      if (result === 'in-use') {
        throw conflict(
          'This work category is used by treatments and cannot be deleted. Deactivate it instead.',
          'WORK_CATEGORY_IN_USE',
        )
      }
      await audit(ActivityActions.WORK_CATEGORY_DELETE, id)
    },
  }
}
