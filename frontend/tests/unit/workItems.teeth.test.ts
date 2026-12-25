import { describe, expect, it } from 'vitest'

import {
  draftsOf,
  emptyItem,
  isQuantityFromTeeth,
  type ItemDraft,
  needsTeeth,
  parseItems,
} from '@/features/clinic/works/workItems'
import type { Translate } from '@/i18n'
import type { WorkCategory } from '@/services/workCategories'
import type { Work } from '@/services/works'

const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${JSON.stringify(values)}` : key) as unknown as Translate

const category = (id: string, extra: Partial<WorkCategory>): WorkCategory => ({
  id,
  name: id,
  price: 50,
  isActive: true,
  toothSelection: 'NONE',
  quantityMode: 'MANUAL',
  chartColor: null,
  createdAt: '',
  updatedAt: '',
  ...extra,
})
const filling = category('filling', { toothSelection: 'REQUIRED', quantityMode: 'PER_TOOTH' })
const canal = category('canal', { toothSelection: 'OPTIONAL' })
const categories = [filling, canal]

const draft = (patch: Partial<ItemDraft>): ItemDraft => ({
  ...emptyItem(),
  price: '50',
  ...patch,
})

describe('work item drafts with teeth', () => {
  it('a REQUIRED category needs teeth on a new row or one that had some, not on an old empty one', () => {
    expect(needsTeeth(draft({ workCategoryId: 'filling' }), filling)).toBe(true)
    expect(needsTeeth(draft({ workCategoryId: 'filling', teeth: ['16'] }), filling)).toBe(false)
    const oldEmpty = draft({
      workCategoryId: 'filling',
      saved: { workCategoryId: 'filling', teeth: [] },
    })
    expect(needsTeeth(oldEmpty, filling)).toBe(false)
    const cleared = draft({
      workCategoryId: 'filling',
      saved: { workCategoryId: 'filling', teeth: ['16'] },
    })
    expect(needsTeeth(cleared, filling)).toBe(true)
    expect(needsTeeth(draft({ workCategoryId: 'canal' }), canal)).toBe(false)
  })

  it('the quantity is read from the teeth only per tooth and with teeth', () => {
    expect(isQuantityFromTeeth(draft({ teeth: ['16'] }), filling)).toBe(true)
    expect(isQuantityFromTeeth(draft({ teeth: [] }), filling)).toBe(false)
    expect(isQuantityFromTeeth(draft({ teeth: ['16'] }), canal)).toBe(false)
  })

  it('always sends teeth, with a chart only when there are some; stops a missing tooth', () => {
    const parsed = parseItems(
      [
        draft({
          workCategoryId: 'filling',
          quantity: '2',
          chartType: 'ADULT',
          teeth: ['16', '26'],
        }),
        draft({ workCategoryId: 'canal', chartType: 'ADULT', teeth: [] }),
      ],
      t,
      categories,
    )
    expect(parsed).toEqual({
      items: [
        {
          workCategoryId: 'filling',
          price: 50,
          quantity: 2,
          chartType: 'ADULT',
          teeth: ['16', '26'],
        },
        { workCategoryId: 'canal', price: 50, quantity: 1, chartType: null, teeth: [] },
      ],
    })
    expect(parseItems([draft({ workCategoryId: 'filling' })], t, categories)).toEqual({
      error: 'teeth.errors.required {"name":"filling"}',
    })
  })

  it('an edited work keeps each row with its saved teeth and chart', () => {
    const [row] = draftsOf({
      items: [
        {
          id: 'i1',
          workCategoryId: 'canal',
          workCategory: { id: 'canal', name: 'canal', chartColor: null },
          price: 200,
          quantity: 1,
          amount: 200,
          chartType: 'MIXED',
          teeth: ['16', '55'],
        },
      ],
    } as Work)
    expect(row).toMatchObject({
      chartType: 'MIXED',
      teeth: ['16', '55'],
      saved: { workCategoryId: 'canal', teeth: ['16', '55'] },
    })
  })
})
