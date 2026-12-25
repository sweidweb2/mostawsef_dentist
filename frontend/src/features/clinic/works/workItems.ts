import type { ChartType } from '@shared/teeth'

import type { Translate } from '@/i18n'
import type { WorkCategory } from '@/services/workCategories'
import { itemsTotal, MAX_ITEM_QUANTITY, type Work, type WorkItemInput } from '@/services/works'

import { parsePrice } from '../settings/price'

/** One row as typed: text inputs until the form is submitted. */
export type ItemDraft = {
  key: string
  workCategoryId: string
  price: string
  quantity: string
  /** null when it has no teeth. */
  chartType: ChartType | null
  teeth: string[]
  /** The teeth the work already has for this row's category (edits), as the API matches them. */
  saved: { workCategoryId: string; teeth: string[] } | null
}

let nextKey = 0
const newKey = () => `item-${++nextKey}`

export const emptyItem = (): ItemDraft => ({
  key: newKey(),
  workCategoryId: '',
  price: '',
  quantity: '1',
  chartType: null,
  teeth: [],
  saved: null,
})

/** The rows of an existing work, to edit. */
export const draftsOf = (work: Work): ItemDraft[] =>
  work.items.map((item) => ({
    key: newKey(),
    workCategoryId: item.workCategoryId,
    price: String(item.price),
    quantity: String(item.quantity),
    chartType: item.chartType,
    teeth: item.teeth,
    saved: { workCategoryId: item.workCategoryId, teeth: item.teeth },
  }))

/** The row's saved teeth, if it still has the category they were saved with. */
export const savedTeethOf = (draft: ItemDraft) =>
  draft.saved && draft.saved.workCategoryId === draft.workCategoryId ? draft.saved.teeth : null

/** PER_TOOTH and with teeth: the quantity is theirs, not typed. */
export const isQuantityFromTeeth = (draft: ItemDraft, category: WorkCategory | undefined) =>
  category?.quantityMode === 'PER_TOOTH' && draft.teeth.length > 0

/**
 * Whether the row needs teeth before saving (the API's rule): a REQUIRED category, unless the
 * row is an old one that never had any.
 */
export function needsTeeth(draft: ItemDraft, category: WorkCategory | undefined): boolean {
  if (category?.toothSelection !== 'REQUIRED' || draft.teeth.length > 0) return false
  const saved = savedTeethOf(draft)
  return saved === null || saved.length > 0
}

const parseQuantity = (text: string) => {
  const value = Number(text.trim())
  return Number.isInteger(value) && value >= 1 && value <= MAX_ITEM_QUANTITY ? value : null
}

/** What the typed rows are worth so far (rows still being typed count as 0). */
export const draftsTotal = (drafts: readonly ItemDraft[]) =>
  itemsTotal(
    drafts.map((d) => ({
      price: parsePrice(d.price) ?? 0,
      quantity: parseQuantity(d.quantity) ?? 0,
    })),
  )

/** Typed rows → the API's items, or the first problem to show under the list. */
export function parseItems(
  drafts: readonly ItemDraft[],
  t: Translate,
  categories: readonly WorkCategory[],
): { items: WorkItemInput[] } | { error: string } {
  const items: WorkItemInput[] = []
  for (const draft of drafts) {
    const price = parsePrice(draft.price)
    const quantity = parseQuantity(draft.quantity)
    const category = categories.find((c) => c.id === draft.workCategoryId)
    if (!draft.workCategoryId) return { error: t('works.errors.itemCategory') }
    if (price === null) return { error: t('works.errors.itemPrice') }
    if (quantity === null) {
      return { error: t('works.errors.itemQuantity', { max: MAX_ITEM_QUANTITY }) }
    }
    if (needsTeeth(draft, category)) {
      return { error: t('teeth.errors.required', { name: category?.name ?? '' }) }
    }
    // Teeth are always sent: what the row shows is what is saved.
    items.push({
      workCategoryId: draft.workCategoryId,
      price,
      quantity,
      chartType: draft.teeth.length > 0 ? draft.chartType : null,
      teeth: draft.teeth,
    })
  }
  return { items }
}

/** "Filling ×2 + Cleaning": the record's works, as one line. */
export function workTitle(work: Pick<Work, 'items'>): string {
  return work.items
    .map((item) =>
      item.quantity > 1 ? `${item.workCategory.name} ⁦×${item.quantity}⁩` : item.workCategory.name,
    )
    .join(' + ')
}
