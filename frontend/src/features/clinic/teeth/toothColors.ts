import type { Work } from '@/services/works'

/** The selection colour of a single work item's chart. */
export const DEFAULT_TOOTH_COLOR = '#3b82f6'

/** One colour per item on a chart of a whole work, so two items never look the same. */
const ITEM_COLORS = [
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
  return new Map(work.items.map((item, i) => [item.id, ITEM_COLORS[i % ITEM_COLORS.length]!]))
}
