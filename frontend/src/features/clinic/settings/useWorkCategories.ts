import { type CrudListApi, useCrudList } from '@/hooks/useCrudList'
import { queryKeys } from '@/lib/query'
import {
  createWorkCategory,
  deleteWorkCategory,
  listWorkCategories,
  updateWorkCategory,
  type WorkCategory,
  type WorkCategoryInput,
} from '@/services/workCategories'

const api: CrudListApi<WorkCategory, WorkCategoryInput> = {
  list: (signal) => listWorkCategories(undefined, undefined, signal).then((page) => page.data),
  create: createWorkCategory,
  update: updateWorkCategory,
  remove: deleteWorkCategory,
}

/** The clinic's price list + CRUD. */
export function useWorkCategories() {
  const { items, ...rest } = useCrudList(
    queryKeys.workCategories.all,
    queryKeys.workCategories.list(),
    api,
  )
  return { categories: items, ...rest }
}
