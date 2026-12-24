/**
 * Desktop preferences the clinic sets in Settings (not secrets, not clinic data):
 *
 * - runInBackground: closing the window hides the app to the tray (next to the clock), so the
 *   automatic backups and jobs keep running; Quit is in the tray menu.
 * - startWithWindows: the app starts (hidden in the tray) when the user signs in to Windows.
 *
 * Stored in `<userData>/preferences.json`. A missing or damaged file means the defaults (both off).
 */
import fs from 'node:fs'

export type Preferences = {
  runInBackground: boolean
  startWithWindows: boolean
}

export const DEFAULT_PREFERENCES: Preferences = {
  runInBackground: false,
  startWithWindows: false,
}

const KEYS = Object.keys(DEFAULT_PREFERENCES) as (keyof Preferences)[]

export function readPreferences(file: string): Preferences {
  try {
    const stored = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
    const prefs = { ...DEFAULT_PREFERENCES }
    for (const key of KEYS) {
      if (typeof stored[key] === 'boolean') prefs[key] = stored[key]
    }
    return prefs
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

/**
 * Validates a change sent by the web page (untrusted): only known keys with boolean values.
 * Returns null when anything else is in it.
 */
export function parsePreferencesPatch(input: unknown): Partial<Preferences> | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null
  const patch: Partial<Preferences> = {}
  for (const [key, value] of Object.entries(input)) {
    if (!KEYS.includes(key as keyof Preferences) || typeof value !== 'boolean') return null
    patch[key as keyof Preferences] = value
  }
  return patch
}

/** Applies a validated patch and saves it atomically. */
export function writePreferences(
  file: string,
  current: Preferences,
  patch: Partial<Preferences>,
): Preferences {
  const next = { ...current, ...patch }
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`)
  fs.renameSync(tmp, file)
  return next
}
