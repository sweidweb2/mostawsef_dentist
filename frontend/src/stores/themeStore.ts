import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import { DEFAULT_THEME, isTheme, type Theme, THEME_STORAGE_KEY } from '@/lib/theme'

type ThemeState = {
  /** The app's colour theme, chosen in clinic Settings (saved on this computer). */
  theme: Theme
  setTheme: (theme: Theme) => void
}

/** UI preference only — a lost value just means the default theme again. */
export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      theme: DEFAULT_THEME,
      setTheme: (theme) => set({ theme }),
    }),
    {
      name: THEME_STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ theme: state.theme }),
      merge: (persisted, current) => {
        const saved = (persisted as { theme?: unknown } | undefined)?.theme
        return isTheme(saved) ? { ...current, theme: saved } : current
      },
    },
  ),
)
