import { describe, expect, it } from 'vitest'

import { draftsOf, emptyItem, type ItemDraft, parseItems } from '@/features/clinic/works/workItems'
import type { Translate } from '@/i18n'
import type { Work } from '@/services/works'

const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${JSON.stringify(values)}` : key) as unknown as Translate

const draft = (patch: Partial<ItemDraft>): ItemDraft => ({
  ...emptyItem(),
  price: '50',
  ...patch,
})

describe('work item drafts with teeth', () => {
  it('always sends teeth, with a chart only when there are some; teeth are never required', () => {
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
    // The quantity stays the typed one, whatever the number of teeth.
    expect(
      parseItems(
        [
          draft({
            workCategoryId: 'filling',
            quantity: '1',
            chartType: 'ADULT',
            teeth: ['16', '26'],
          }),
        ],
        t,
      ),
    ).toEqual({
      items: [
        {
          workCategoryId: 'filling',
          price: 50,
          quantity: 1,
          chartType: 'ADULT',
          teeth: ['16', '26'],
        },
      ],
    })
    expect(parseItems([draft({ workCategoryId: 'filling' })], t)).toEqual({
      items: [{ workCategoryId: 'filling', price: 50, quantity: 1, chartType: null, teeth: [] }],
    })
  })

  it('an edited work keeps each row with its saved teeth and chart', () => {
    const [row] = draftsOf({
      items: [
        {
          id: 'i1',
          workCategoryId: 'canal',
          workCategory: { id: 'canal', name: 'canal' },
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
