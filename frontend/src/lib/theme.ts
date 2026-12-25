/**
 * App colour themes. The palettes themselves live in `src/index.css` (`[data-theme='…']`); this
 * module only names them and puts the chosen one on `<html data-theme>`.
 */
export const THEMES = ['soft-dark', 'warm-light', 'pure-black'] as const
export type Theme = (typeof THEMES)[number]

export const DEFAULT_THEME: Theme = 'soft-dark'

/** localStorage key — also read by `public/theme-init.js` before the first paint. */
export const THEME_STORAGE_KEY = 'app-theme'

export const isTheme = (value: unknown): value is Theme =>
  typeof value === 'string' && (THEMES as readonly string[]).includes(value)

/** Light or dark, for third-party widgets that only know those two (the toaster). */
export const themeScheme = (theme: Theme): 'light' | 'dark' =>
  theme === 'warm-light' ? 'light' : 'dark'

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement) {
  root.dataset.theme = theme
}
