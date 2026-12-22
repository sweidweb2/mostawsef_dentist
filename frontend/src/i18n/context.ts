import { createContext, useContext } from 'react'

import { toastApiError } from '@/services/toast'

import {
  DEFAULT_LOCALE,
  type Direction,
  type Locale,
  LOCALES,
  type MessageKey,
  type Translate,
  translate,
} from './i18n'

export type I18n = {
  locale: Locale
  dir: Direction
  /** BCP 47 tag for `Intl` formatting. */
  intl: string
  t: Translate
  formatDate: (date: Date | number, options?: Intl.DateTimeFormatOptions) => string
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string
  /** Error toast titled `t(key)`; outside English the server's message becomes its detail. */
  toastError: (error: unknown, key: MessageKey) => void
}

export function createI18n(locale: Locale): I18n {
  const config = LOCALES[locale]
  const t: Translate = (key, params) => translate(locale, key, params)
  return {
    locale,
    dir: config.dir,
    intl: config.intl,
    t,
    formatDate: (date, options) => new Intl.DateTimeFormat(config.intl, options).format(date),
    formatNumber: (value, options) => new Intl.NumberFormat(config.intl, options).format(value),
    toastError: (error, key) => toastApiError(error, t(key), { headline: locale !== 'en' }),
  }
}

/** English outside a `LocaleBoundary` (portal, sign-in, error pages). */
export const I18nContext = createContext<I18n>(createI18n(DEFAULT_LOCALE))

/** Text + formatting for where the component renders (clinic → chosen language). */
export const useI18n = () => useContext(I18nContext)
