/** Display helpers for wall-clock patient dates (`YYYY-MM-DD`) — never shifted by the time zone. */

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d)
}

const MEDIUM_DAY: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' }

/** `2026-12-22` → `Dec 22, 2026` in `intl` (the screen's language tag); null → em dash. */
export function formatDateKey(key: string | null, intl = 'en-US'): string {
  if (!key) return '—'
  return parseDateKey(key).toLocaleDateString(intl, MEDIUM_DAY)
}

/** An ISO timestamp (`createdAt`) → its local day, `Dec 22, 2026`, in `intl`. */
export function formatTimestampDay(iso: string, intl = 'en-US'): string {
  return new Date(iso).toLocaleDateString(intl, MEDIUM_DAY)
}

/** Whole years between `dateOfBirth` and `now`; null when unknown or in the future. */
export function ageFrom(dateOfBirth: string | null, now: Date): number | null {
  if (!dateOfBirth) return null
  const birth = parseDateKey(dateOfBirth)
  let age = now.getFullYear() - birth.getFullYear()
  const beforeBirthday =
    now.getMonth() < birth.getMonth() ||
    (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate())
  if (beforeBirthday) age -= 1
  return age >= 0 ? age : null
}
