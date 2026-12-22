/** A page of a paginated list endpoint (`?page=&limit=`). */
export type Page<T> = {
  data: T[]
  meta: { page: number; limit: number; total: number }
}

/** Wraps one page of rows with its paging meta. */
export function toPage<T>(
  data: T[],
  total: number,
  query: { page: number; limit: number },
): Page<T> {
  return { data, meta: { page: query.page, limit: query.limit, total } }
}
