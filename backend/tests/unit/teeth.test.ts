import { describe, expect, it } from 'vitest'

import {
  ADULT_LOWER,
  ADULT_UPPER,
  CHART_ROWS,
  chartTypeForAge,
  CHILD_LOWER,
  CHILD_UPPER,
  fitsChart,
  isToothCode,
  MAX_ITEM_TEETH,
  resolveItemTeeth,
  type SavedItemTeeth,
  toothKind,
  type ToothSettings,
} from '../../../shared/src/teeth.js'
import {
  createWorkCategoryBodySchema,
  updateWorkCategoryBodySchema,
} from '../../src/modules/work-categories/work-categories.schema.js'
import { createWorkBodySchema } from '../../src/modules/works/works.schema.js'
import { resolveItems } from '../../src/modules/works/works.service.js'

const NONE: ToothSettings = { toothSelection: 'NONE', quantityMode: 'MANUAL' }
const OPTIONAL: ToothSettings = { toothSelection: 'OPTIONAL', quantityMode: 'MANUAL' }
const REQUIRED: ToothSettings = { toothSelection: 'REQUIRED', quantityMode: 'MANUAL' }
const PER_TOOTH: ToothSettings = { toothSelection: 'REQUIRED', quantityMode: 'PER_TOOTH' }

const saved = (teeth: string[], quantity = 1): SavedItemTeeth => ({
  chartType: teeth.length ? 'ADULT' : null,
  teeth,
  quantity,
})

describe('FDI codes and chart layout', () => {
  it('accepts adult 11–48 and child 51–85 codes only', () => {
    for (const code of ['11', '18', '28', '38', '48', '51', '55', '65', '75', '85']) {
      expect(isToothCode(code)).toBe(true)
    }
    for (const code of ['10', '19', '49', '56', '86', '91', '1', '111', 'ab', '']) {
      expect(isToothCode(code)).toBe(false)
    }
  })

  it('lays rows out as the dentist faces the patient (patient right = screen left)', () => {
    expect(ADULT_UPPER).toEqual('18 17 16 15 14 13 12 11 21 22 23 24 25 26 27 28'.split(' '))
    expect(ADULT_LOWER).toEqual('48 47 46 45 44 43 42 41 31 32 33 34 35 36 37 38'.split(' '))
    expect(CHILD_UPPER).toEqual('55 54 53 52 51 61 62 63 64 65'.split(' '))
    expect(CHILD_LOWER).toEqual('85 84 83 82 81 71 72 73 74 75'.split(' '))
    expect(CHART_ROWS.MIXED).toEqual([ADULT_UPPER, CHILD_UPPER, CHILD_LOWER, ADULT_LOWER])
    expect(MAX_ITEM_TEETH).toBe(52)
  })

  it('knows which chart a code belongs on and what kind of tooth it is', () => {
    expect(fitsChart('16', 'ADULT')).toBe(true)
    expect(fitsChart('55', 'ADULT')).toBe(false)
    expect(fitsChart('55', 'CHILD')).toBe(true)
    expect(fitsChart('16', 'CHILD')).toBe(false)
    expect(fitsChart('16', 'MIXED') && fitsChart('55', 'MIXED')).toBe(true)
    expect(toothKind('11')).toBe('centralIncisor')
    expect(toothKind('14')).toBe('firstPremolar')
    expect(toothKind('48')).toBe('thirdMolar')
    expect(toothKind('54')).toBe('firstMolar')
    expect(toothKind('83')).toBe('canine')
  })

  it('picks the default chart from the age on the day', () => {
    expect(chartTypeForAge(null, '2026-12-25')).toBe('ADULT')
    expect(chartTypeForAge('2021-12-26', '2026-12-25')).toBe('CHILD') // 4, birthday tomorrow
    expect(chartTypeForAge('2020-12-25', '2026-12-25')).toBe('MIXED') // 6 today
    expect(chartTypeForAge('2014-01-01', '2026-12-25')).toBe('MIXED') // 12
    expect(chartTypeForAge('2013-12-25', '2026-12-25')).toBe('ADULT') // 13 today
  })
})

describe('resolveItemTeeth', () => {
  const resolve = (
    input: Parameters<typeof resolveItemTeeth>[0],
    category: ToothSettings,
    previous: SavedItemTeeth | null = null,
  ) => resolveItemTeeth(input, category, previous)

  it('refuses invalid codes, duplicates, a missing chart and codes off the chart', () => {
    const refusal = (input: Parameters<typeof resolveItemTeeth>[0]) => {
      const result = resolve(input, OPTIONAL)
      return result.ok ? null : result.reason
    }
    expect(refusal({ quantity: 1, chartType: 'ADULT', teeth: ['19'] })).toBe('invalid-code')
    expect(refusal({ quantity: 1, chartType: 'ADULT', teeth: ['16', '16'] })).toBe('duplicate')
    expect(refusal({ quantity: 1, teeth: ['16'] })).toBe('chart-missing')
    expect(refusal({ quantity: 1, chartType: 'ADULT', teeth: ['55'] })).toBe('wrong-chart')
    expect(refusal({ quantity: 1, chartType: 'CHILD', teeth: ['16'] })).toBe('wrong-chart')
    expect(refusal({ quantity: 1, chartType: 'MIXED', teeth: ['16', '55'] })).toBe(null)
  })

  it('NONE takes no new teeth but keeps teeth saved before the setting changed', () => {
    expect(resolve({ quantity: 1, chartType: 'ADULT', teeth: ['16'] }, NONE)).toEqual({
      ok: false,
      reason: 'teeth-not-allowed',
    })
    expect(resolve({ quantity: 1, teeth: [] }, NONE)).toMatchObject({ ok: true, teeth: [] })
    // Saved under OPTIONAL, category now NONE: re-sent unchanged or omitted → kept.
    expect(
      resolve({ quantity: 1, chartType: 'ADULT', teeth: ['16'] }, NONE, saved(['16'])),
    ).toMatchObject({ ok: true, teeth: ['16'] })
    expect(resolve({ quantity: 1 }, NONE, saved(['16']))).toMatchObject({
      ok: true,
      teeth: ['16'],
      chartType: 'ADULT',
    })
    // …but can't gain teeth, and can still be cleared.
    expect(
      resolve({ quantity: 1, chartType: 'ADULT', teeth: ['16', '26'] }, NONE, saved(['16'])),
    ).toMatchObject({ ok: false })
    expect(resolve({ quantity: 1, teeth: [] }, NONE, saved(['16']))).toMatchObject({ ok: true })
  })

  it('OPTIONAL allows teeth or none; no teeth stores no chart', () => {
    expect(resolve({ quantity: 1, chartType: 'ADULT', teeth: [] }, OPTIONAL)).toEqual({
      ok: true,
      chartType: null,
      teeth: [],
      quantity: 1,
    })
    expect(resolve({ quantity: 3, chartType: 'ADULT', teeth: ['26', '16'] }, OPTIONAL)).toEqual({
      ok: true,
      chartType: 'ADULT',
      teeth: ['16', '26'],
      quantity: 3,
    })
  })

  it('REQUIRED needs teeth on a new item or when clearing, not on an old item without any', () => {
    expect(resolve({ quantity: 1, teeth: [] }, REQUIRED)).toMatchObject({
      ok: false,
      reason: 'teeth-required',
    })
    expect(resolve({ quantity: 1 }, REQUIRED)).toMatchObject({ ok: false })
    expect(resolve({ quantity: 1, teeth: [] }, REQUIRED, saved(['16']))).toMatchObject({
      ok: false,
      reason: 'teeth-required',
    })
    // An item saved before the category required teeth stays editable without them.
    expect(resolve({ quantity: 4, teeth: [] }, REQUIRED, saved([], 4))).toMatchObject({
      ok: true,
      quantity: 4,
    })
  })

  it('PER_TOOTH sets the quantity to the number of teeth; MANUAL never does', () => {
    expect(
      resolve({ quantity: 9, chartType: 'ADULT', teeth: ['16', '26', '36'] }, PER_TOOTH),
    ).toMatchObject({ ok: true, quantity: 3 })
    expect(
      resolve({ quantity: 9, chartType: 'ADULT', teeth: ['16', '26', '36'] }, REQUIRED),
    ).toMatchObject({ ok: true, quantity: 9 })
    // Old PER_TOOTH item without teeth keeps its typed quantity.
    expect(resolve({ quantity: 5, teeth: [] }, PER_TOOTH, saved([], 5))).toMatchObject({
      ok: true,
      quantity: 5,
    })
    // Teeth changed → synced; unchanged (saved under MANUAL) → stored quantity kept.
    expect(
      resolve({ quantity: 1, chartType: 'ADULT', teeth: ['16', '26'] }, PER_TOOTH, saved(['16'])),
    ).toMatchObject({ quantity: 2 })
    expect(
      resolve({ quantity: 7, chartType: 'ADULT', teeth: ['16'] }, PER_TOOTH, saved(['16'], 1)),
    ).toMatchObject({ quantity: 1 })
  })

  it('resolveItems matches saved teeth by category and lets two items share a tooth', () => {
    const current = {
      items: [{ workCategoryId: 'canal', chartType: 'ADULT' as const, teeth: ['16'], quantity: 1 }],
    }
    const result = resolveItems(
      [
        { workCategoryId: 'canal', price: 100, quantity: 1 },
        { workCategoryId: 'crown', price: 300, quantity: 1, chartType: 'ADULT', teeth: ['16'] },
      ],
      { canal: OPTIONAL, crown: PER_TOOTH },
      current as never,
    )
    expect(result).toEqual([
      { workCategoryId: 'canal', price: 100, quantity: 1, chartType: 'ADULT', teeth: ['16'] },
      { workCategoryId: 'crown', price: 300, quantity: 1, chartType: 'ADULT', teeth: ['16'] },
    ])
  })
})

describe('schemas', () => {
  const work = (teeth: unknown) => ({
    patientId: 'p',
    doctorId: 'd',
    items: [{ workCategoryId: 'c', price: 1, quantity: 1, chartType: 'ADULT', teeth }],
  })

  it('item teeth: valid FDI codes, each once', () => {
    expect(createWorkBodySchema.safeParse(work(['16', '55'])).success).toBe(true)
    expect(createWorkBodySchema.safeParse(work(['99'])).success).toBe(false)
    expect(createWorkBodySchema.safeParse(work(['16', '16'])).success).toBe(false)
  })

  it('category: PER_TOOTH only with REQUIRED; colour is #rrggbb or blank', () => {
    const base = { name: 'Crown', price: 300 }
    expect(
      createWorkCategoryBodySchema.safeParse({
        ...base,
        toothSelection: 'OPTIONAL',
        quantityMode: 'PER_TOOTH',
      }).success,
    ).toBe(false)
    expect(
      createWorkCategoryBodySchema.parse({
        ...base,
        toothSelection: 'REQUIRED',
        quantityMode: 'PER_TOOTH',
        chartColor: ' ',
      }),
    ).toMatchObject({ quantityMode: 'PER_TOOTH', chartColor: null })
    expect(updateWorkCategoryBodySchema.safeParse({ chartColor: 'red' }).success).toBe(false)
    expect(updateWorkCategoryBodySchema.parse({ chartColor: '#A1b2C3' })).toEqual({
      chartColor: '#A1b2C3',
    })
  })
})
