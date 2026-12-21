/**
 * colors.ts — semantic palette for light mode (neutral placeholder — set your brand here).
 * Source of truth for brand tokens. Keep in sync with `src/index.css` (:root).
 * Dark mode remains TBD.
 */

export const colors = {
  light: {
    primary: '#171717',
    secondary: '#F5F5F5',
    background: '#FFFFFF',
    surface: '#FFFFFF',
    text: '#0A0A0A',
    textMuted: '#737373',
    border: '#E5E5E5',
    success: '#16A34A',
    warning: '#D97706',
    error: '#DC2626',
    info: '#2563EB',
    disabled: '#9CA3AF',
  },
  // dark: { … } — TBD
} as const

export type ColorToken = keyof typeof colors.light
