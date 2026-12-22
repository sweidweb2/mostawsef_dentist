/** Pure i18n core: locales, message lookup, Intl formatting. No React here. */
import { ar as dateFnsAr, enUS as dateFnsEn, type Locale as DateFnsLocale } from 'date-fns/locale'

import { ar } from './locales/ar'
import { en, type Messages } from './locales/en'

export type Locale = 'en' | 'ar'
export type Direction = 'ltr' | 'rtl'

type LocaleConfig = {
  dir: Direction
  /** BCP 47 tag for `Intl` and `toLocale*String`. Arabic keeps Latin digits (`nu-latn`). */
  intl: string
  /** FullCalendar locale code (its Arabic locale also switches the calendar to RTL). */
  calendar: string
  dateFns: DateFnsLocale
  messages: Messages
}

export const LOCALES: Record<Locale, LocaleConfig> = {
  en: { dir: 'ltr', intl: 'en-US', calendar: 'en', dateFns: dateFnsEn, messages: en },
  ar: { dir: 'rtl', intl: 'ar-u-nu-latn', calendar: 'ar', dateFns: dateFnsAr, messages: ar },
}

export const DEFAULT_LOCALE: Locale = 'en'

export const isLocale = (value: unknown): value is Locale => value === 'en' || value === 'ar'

/** Every dotted path to a string in the English messages, e.g. `'common.save'`. */
type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>
}[keyof T & string]
export type MessageKey = Leaves<Messages>

export type MessageParams = Record<string, string | number>

function lookup(messages: Messages, key: string): string | undefined {
  let node: unknown = messages
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined
    node = (node as Record<string, unknown>)[part]
  }
  return typeof node === 'string' ? node : undefined
}

/** Message for `key` in `locale` (English, then the key itself, as fallbacks), `{x}` filled in. */
export function translate(locale: Locale, key: MessageKey, params?: MessageParams): string {
  const text = lookup(LOCALES[locale].messages, key) ?? lookup(en, key) ?? key
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  )
}

export type Translate = (key: MessageKey, params?: MessageParams) => string
