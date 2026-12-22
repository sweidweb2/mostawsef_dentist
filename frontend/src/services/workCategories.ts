import { apiRequest } from './api'

/** One entry of the clinic's price list. */
export type WorkCategory = {
  id: string
  name: string
  /** Default price (USD), two decimals at most. */
  price: number
  createdAt: string
  updatedAt: string
}

export type WorkCategoryInput = { name: string; price: number }

export type WorkCategoriesPage = {
  data: WorkCategory[]
  meta: { page: number; limit: number; total: number }
}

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
