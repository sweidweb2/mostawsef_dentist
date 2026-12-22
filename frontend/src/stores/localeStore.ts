import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import { DEFAULT_LOCALE, isLocale, type Locale } from '@/i18n/i18n'

type LocaleState = {
  /** The clinic area's language, chosen in clinic Settings (saved on this computer). */
  clinicLocale: Locale
  setClinicLocale: (locale: Locale) => void
  /**
   * Language currently on screen: `clinicLocale` inside the clinic, English elsewhere. Set by
   * `LocaleBoundary`; read by UI mounted outside the routes (the toaster).
   */
  activeLocale: Locale
  setActiveLocale: (locale: Locale) => void
}

/** UI preference only — a lost value just means English again. */
export const useLocaleStore = create<LocaleState>()(
  persist(
    (set) => ({
      clinicLocale: DEFAULT_LOCALE,
      setClinicLocale: (clinicLocale) => set({ clinicLocale }),
      activeLocale: DEFAULT_LOCALE,
      setActiveLocale: (activeLocale) => set({ activeLocale }),
    }),
    {
      name: 'clinic-locale',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ clinicLocale: state.clinicLocale }),
      merge: (persisted, current) => {
        const saved = (persisted as { clinicLocale?: unknown } | undefined)?.clinicLocale
        return isLocale(saved) ? { ...current, clinicLocale: saved } : current
      },
    },
  ),
)
