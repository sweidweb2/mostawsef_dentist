import type { FilterOption } from '@/components/data-table'
import type { Translate } from '@/i18n'

/** "Newest first" / "Oldest first" — the date order of the clinic's lists. */
export const dateSortOptions = (t: Translate): FilterOption[] => [
  { value: 'newest', label: t('common.newestFirst') },
  { value: 'oldest', label: t('common.oldestFirst') },
]
