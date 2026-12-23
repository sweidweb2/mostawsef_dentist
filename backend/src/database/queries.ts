/** Query-building helpers shared by the repositories. */

/** `skip` / `take` for one page of a `?page=&limit=` list. */
export const pageArgs = ({ page, limit }: { page: number; limit: number }) => ({
  skip: (page - 1) * limit,
  take: limit,
})

/** `from <= value <= to` with either end optional; undefined when neither is given. */
export function between(from?: Date, to?: Date): { gte?: Date; lte?: Date } | undefined {
  if (!from && !to) return undefined
  return { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) }
}

/** Case-insensitive "contains" text filter. */
export const containsText = (value: string) => ({ contains: value, mode: 'insensitive' as const })
