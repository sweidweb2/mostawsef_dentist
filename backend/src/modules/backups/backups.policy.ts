/**
 * When an automatic backup should run — pure, so every rule is unit-tested.
 *
 *   ON_START  data changed after the last backup (the last session ended without one: power cut,
 *             crash, Windows shut down with the app open)
 *   DAILY     the app stayed open: a day since the last backup, and data changed
 *   ON_CLOSE  the app is closing and data changed since the last backup
 *
 * Whatever the trigger: always when there has never been a backup, or the last one is a week old
 * (a safety net if change tracking ever misses something). Never when nothing changed otherwise,
 * so opening and closing the app five times a day doesn't make five identical copies.
 */
import type { AutoBackupTrigger } from './backups.types.js'

const HOUR_MS = 60 * 60 * 1000
export const DAILY_AFTER_MS = 24 * HOUR_MS
export const ALWAYS_AFTER_MS = 7 * 24 * HOUR_MS

export type AutoBackupDecision =
  | { run: true; reason: 'first-backup' | 'week-old' | 'data-changed' }
  | { run: false; reason: 'no-changes' | 'too-recent' }

export function decideAutoBackup(input: {
  trigger: AutoBackupTrigger
  lastSuccessAt: Date | null
  /** Clinic data changes recorded since `lastSuccessAt` (ignored when there is none). */
  changesSince: number
  now: Date
}): AutoBackupDecision {
  const { trigger, lastSuccessAt, changesSince, now } = input
  if (!lastSuccessAt) return { run: true, reason: 'first-backup' }

  const age = now.getTime() - lastSuccessAt.getTime()
  if (age >= ALWAYS_AFTER_MS) return { run: true, reason: 'week-old' }
  if (changesSince === 0) return { run: false, reason: 'no-changes' }
  if (trigger === 'DAILY' && age < DAILY_AFTER_MS) return { run: false, reason: 'too-recent' }
  return { run: true, reason: 'data-changed' }
}
