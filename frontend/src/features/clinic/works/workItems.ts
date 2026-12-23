import type { Translate } from '@/i18n'
import { itemsTotal, MAX_ITEM_QUANTITY, type Work, type WorkItemInput } from '@/services/works'

import { parsePrice } from '../settings/price'

/** One row as typed: text inputs until the form is submitted. */
export type ItemDraft = { key: string; workCategoryId: string; price: string; quantity: string }

let nextKey = 0
const newKey = () => `item-${++nextKey}`

export const emptyItem = (): ItemDraft => ({
  key: newKey(),
  workCategoryId: '',
  price: '',
  quantity: '1',
})

/** The rows of an existing work, to edit. */
export const draftsOf = (work: Work): ItemDraft[] =>
  work.items.map((item) => ({
    key: newKey(),
    workCategoryId: item.workCategoryId,
    price: String(item.price),
    quantity: String(item.quantity),
  }))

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
): { items: WorkItemInput[] } | { error: string } {
  const items: WorkItemInput[] = []
  for (const draft of drafts) {
    const price = parsePrice(draft.price)
    const quantity = parseQuantity(draft.quantity)
    if (!draft.workCategoryId) return { error: t('works.errors.itemCategory') }
    if (price === null) return { error: t('works.errors.itemPrice') }
    if (quantity === null) {
      return { error: t('works.errors.itemQuantity', { max: MAX_ITEM_QUANTITY }) }
    }
    items.push({ workCategoryId: draft.workCategoryId, price, quantity })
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
