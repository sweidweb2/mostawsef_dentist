import { type CrudListApi, useCrudList } from '@/hooks/useCrudList'
import { queryKeys } from '@/lib/query'
import {
  createWorkCategory,
  deleteWorkCategory,
  listAllWorkCategories,
  updateWorkCategory,
  type WorkCategory,
  type WorkCategoryInput,
} from '@/services/workCategories'

const api: CrudListApi<WorkCategory, WorkCategoryInput> = {
  // Every page: a price list cut at the API's page size would hide entries from every picker.
  list: listAllWorkCategories,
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
