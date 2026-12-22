import type { WorkCategoriesPage, WorkCategory, WorkCategoryInput } from '@shared/work-categories'

import { apiRequest } from './api'

export type { WorkCategoriesPage, WorkCategory, WorkCategoryInput } from '@shared/work-categories'

const BASE = '/work-categories'

/** The API caps a page at 100 — the clinic's whole price list fits in one. */
export const WORK_CATEGORIES_PAGE_LIMIT = 100

export function listWorkCategories(
  page = 1,
  limit = WORK_CATEGORIES_PAGE_LIMIT,
  signal?: AbortSignal,
): Promise<WorkCategoriesPage> {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) }).toString()
  return apiRequest<WorkCategoriesPage>(`${BASE}?${query}`, { signal })
}

export function createWorkCategory(input: WorkCategoryInput): Promise<WorkCategory> {
  return apiRequest<WorkCategory>(BASE, { method: 'POST', body: JSON.stringify(input) })
}

export function updateWorkCategory(
  id: string,
  input: Partial<WorkCategoryInput>,
): Promise<WorkCategory> {
  return apiRequest<WorkCategory>(`${BASE}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export function deleteWorkCategory(id: string): Promise<void> {
  return apiRequest<void>(`${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
