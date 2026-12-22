import { type ReactNode, useLayoutEffect, useMemo } from 'react'
import { DirectionProvider } from '@base-ui/react/direction-provider'

import { useLocaleStore } from '@/stores/localeStore'

import { createI18n, I18nContext } from './context'
import { DEFAULT_LOCALE, LOCALES } from './i18n'

/**
 * Applies the clinic language to everything inside it: `useI18n()` text, `<html lang dir>`
 * (so portals — dialogs, popovers, toasts — follow), and Base UI's direction. On unmount the
 * document goes back to English/LTR, so the portal and sign-in screens are unaffected.
 */
export function LocaleBoundary({ children }: { children: ReactNode }) {
  const locale = useLocaleStore((s) => s.clinicLocale)
  const setActiveLocale = useLocaleStore((s) => s.setActiveLocale)
  const i18n = useMemo(() => createI18n(locale), [locale])

  // Layout effect: the attributes change before paint, so there is no LTR flash.
  useLayoutEffect(() => {
    const html = document.documentElement
    html.lang = locale
    html.dir = LOCALES[locale].dir
    setActiveLocale(locale)
    return () => {
      html.lang = DEFAULT_LOCALE
      html.dir = LOCALES[DEFAULT_LOCALE].dir
      setActiveLocale(DEFAULT_LOCALE)
    }
  }, [locale, setActiveLocale])

  return (
    <I18nContext.Provider value={i18n}>
      <DirectionProvider direction={i18n.dir}>{children}</DirectionProvider>
    </I18nContext.Provider>
  )
}
