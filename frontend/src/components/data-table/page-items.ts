/** Rows-per-page choices (the API caps a page at 100). */
export const DEFAULT_PAGE_SIZES = [10, 20, 50, 100] as const

export type PageItem = number | 'start-ellipsis' | 'end-ellipsis'

/**
 * Numbered pages to show: always the first and last page, the current one with `siblings` on
 * each side, and an ellipsis for every gap. Keeps the bar a constant width while paging.
 * e.g. (6, 20) → [1, '…', 5, 6, 7, '…', 20]
 */
export function getPageItems(current: number, totalPages: number, siblings = 1): PageItem[] {
  // first + last + current + siblings + two ellipsis slots
  const slots = siblings * 2 + 5
  if (totalPages <= slots) return Array.from({ length: totalPages }, (_, i) => i + 1)

  const page = Math.min(Math.max(current, 1), totalPages)
  const left = Math.max(page - siblings, 2)
  const right = Math.min(page + siblings, totalPages - 1)
  const showStart = left > 3
  const showEnd = right < totalPages - 2

  if (!showStart) {
    const end = slots - 2
    return [...range(1, end), 'end-ellipsis', totalPages]
  }
  if (!showEnd) {
    const start = totalPages - (slots - 3)
    return [1, 'start-ellipsis', ...range(start, totalPages)]
  }
  return [1, 'start-ellipsis', ...range(left, right), 'end-ellipsis', totalPages]
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
}

export function totalPagesFor(total: number, limit: number): number {
  return Math.max(1, Math.ceil(total / limit))
}
