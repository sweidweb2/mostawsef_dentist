import { describe, expect, it } from 'vitest'

import { formatMonth, formatMonthDay } from '@/features/clinic/doctors/month'
import { createI18n, LOCALES, type MessageKey, translate } from '@/i18n'
import { ar } from '@/i18n/locales/ar'
import { en } from '@/i18n/locales/en'

/** Every dotted key with its value, for comparing the two dictionaries. */
function flatten(node: object, prefix = ''): Map<string, string> {
  const out = new Map<string, string>()
  for (const [key, value] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') out.set(path, value)
    else for (const [k, v] of flatten(value as object, path)) out.set(k, v)
  }
  return out
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('dictionaries', () => {
  const enKeys = flatten(en)
  const arKeys = flatten(ar)

  it('Arabic has exactly the English keys', () => {
    expect([...arKeys.keys()].sort()).toEqual([...enKeys.keys()].sort())
  })

  it('every Arabic message keeps the English placeholders and is not empty', () => {
    for (const [key, text] of enKeys) {
      const arabic = arKeys.get(key) ?? ''
      expect(arabic.trim(), key).not.toBe('')
      expect(placeholders(arabic), key).toEqual(placeholders(text))
    }
  })
})

describe('translate', () => {
  it('looks a key up in the requested language', () => {
    expect(translate('en', 'common.save')).toBe('Save')
    expect(translate('ar', 'common.save')).toBe('حفظ')
  })

  it('fills placeholders and leaves unknown ones as they are', () => {
    expect(translate('en', 'dataTable.showing', { from: 1, to: 20, total: 45 })).toBe(
      'Showing 1–20 of 45',
    )
    expect(translate('en', 'dataTable.page')).toBe('Page {page}')
  })

  it('falls back to the key for a missing message', () => {
    expect(translate('ar', 'nope.missing' as MessageKey)).toBe('nope.missing')
  })
})

describe('createI18n', () => {
  it('maps each language to its direction', () => {
    expect(createI18n('en').dir).toBe('ltr')
    expect(createI18n('ar').dir).toBe('rtl')
  })

  it('formats numbers with Latin digits in Arabic', () => {
    expect(createI18n('ar').formatNumber(1234)).toMatch(/1.?234/)
    expect(createI18n('ar').formatNumber(1234)).not.toMatch(/[٠-٩]/)
  })
})

describe('month labels', () => {
  it('stay English by default and follow the given language', () => {
    expect(formatMonth('2026-01')).toBe('January 2026')
    expect(formatMonth('2026-01', LOCALES.ar.intl)).toContain('يناير')
    expect(formatMonthDay('2026-01', 5, LOCALES.ar.intl)).toContain('5')
  })
})
