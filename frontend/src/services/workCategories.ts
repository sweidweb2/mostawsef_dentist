import type { WorkCategoriesPage, WorkCategory, WorkCategoryInput } from '@shared/work-categories'

import { apiRequest } from './api'
import { fetchAllPages } from './pages'
import { toQueryString, withId } from './url'

export type { WorkCategoriesPage, WorkCategory, WorkCategoryInput } from '@shared/work-categories'

const BASE = '/work-categories'

/** The API's largest page. */
export const WORK_CATEGORIES_PAGE_LIMIT = 100

export function listWorkCategories(
  page = 1,
  limit = WORK_CATEGORIES_PAGE_LIMIT,
  signal?: AbortSignal,
): Promise<WorkCategoriesPage> {
  const query = toQueryString({ page, limit })
  return apiRequest<WorkCategoriesPage>(`${BASE}?${query}`, { signal })
}

/** The whole price list, every page of it (sorted by name, like each page). */
export function listAllWorkCategories(signal?: AbortSignal): Promise<WorkCategory[]> {
  return fetchAllPages((page) => listWorkCategories(page, WORK_CATEGORIES_PAGE_LIMIT, signal))
}

export function createWorkCategory(input: WorkCategoryInput): Promise<WorkCategory> {
  return apiRequest<WorkCategory>(BASE, { method: 'POST', body: JSON.stringify(input) })
}

export function updateWorkCategory(
  id: string,
  input: Partial<WorkCategoryInput>,
): Promise<WorkCategory> {
  return apiRequest<WorkCategory>(withId(BASE, id), {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export function deleteWorkCategory(id: string): Promise<void> {
  return apiRequest<void>(withId(BASE, id), { method: 'DELETE' })
}
