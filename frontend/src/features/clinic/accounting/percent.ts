/** Typed text → a percent from 0 to 100 with up to 2 decimals, or null. */
export function parsePercent(text: string): number | null {
  const value = text.trim()
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(value)) return null
  const percent = Number(value)
  return percent <= 100 ? percent : null
}

/** `45` → `45`, `45.5` → `45.5` (no trailing zeros), for an input's text. */
export const percentText = (percent: number) => String(Math.round(percent * 100) / 100)
