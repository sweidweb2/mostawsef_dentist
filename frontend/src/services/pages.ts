import type { Page } from '@shared/page'

/**
 * Every row of a paged list (the API caps a page at 100): the first page, then the others in
 * parallel. A row that moved between two pages while they loaded is kept once.
 */
export async function fetchAllPages<T extends { id: string }>(
  fetchPage: (page: number) => Promise<Page<T>>,
): Promise<T[]> {
  const first = await fetchPage(1)
  const pageCount = Math.ceil(first.meta.total / first.meta.limit)
  const rest = await Promise.all(
    Array.from({ length: Math.max(pageCount - 1, 0) }, (_, i) => fetchPage(i + 2)),
  )
  const byId = new Map<string, T>()
  for (const row of [first, ...rest].flatMap((page) => page.data)) {
    if (!byId.has(row.id)) byId.set(row.id, row)
  }
  return [...byId.values()]
}
