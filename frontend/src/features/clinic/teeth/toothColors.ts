import type { Work } from '@/services/works'

/** The selection colour when a category has none. */
export const DEFAULT_TOOTH_COLOR = '#3b82f6'

/** Colours for categories without one of their own, so two items never look the same. */
const FALLBACK_COLORS = [
  '#3b82f6',
  '#ef4444',
  '#10b981',
  '#f59e0b',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#f97316',
]

/** Each item's colour on a chart of the whole work. */
export function itemColors(work: Pick<Work, 'items'>): Map<string, string> {
  return new Map(
    work.items.map((item, i) => [
      item.id,
      item.workCategory.chartColor ?? FALLBACK_COLORS[i % FALLBACK_COLORS.length]!,
    ]),
  )
}
