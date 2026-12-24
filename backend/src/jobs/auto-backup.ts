import type { AppConfig } from '../config/index.js'
import { getLogger } from '../logging/index.js'
import type { AutoBackupTrigger } from '../modules/backups/backups.types.js'
import { runAutomaticBackup } from '../modules/backups/index.js'
import { reportError } from '../modules/error-logs/index.js'

/** Let startup (migrations, first screens) settle before the catch-up backup. */
export const AUTO_BACKUP_FIRST_RUN_MS = 2 * 60 * 1000
/** While the app stays open, check hourly whether a daily backup is due. */
export const AUTO_BACKUP_INTERVAL_MS = 60 * 60 * 1000

type Run = (trigger: AutoBackupTrigger) => Promise<{ status: string; reason?: string }>

/** One check. Never throws — failures are reported (the run's FAILED row stays in the history). */
export async function runAutoBackupCheck(trigger: AutoBackupTrigger, run: Run): Promise<void> {
  try {
    const outcome = await run(trigger)
    getLogger().info({ trigger, ...outcome, backup: undefined }, 'auto backup check')
  } catch (error) {
    await reportError(error, { source: 'JOB', meta: { job: 'auto-backup', trigger } })
  }
}

/**
 * In-process schedule (the desktop app has no cron): one ON_START check shortly after launch
 * (catches up a session that ended without a backup), then a DAILY check every hour. The
 * ON_CLOSE backup is asked by the desktop shell when the app quits. The rules of when a backup
 * actually runs live in modules/backups/backups.policy.ts. Timers are unref'd.
 */
export function startAutoBackups(
  config: AppConfig,
  run: Run = (trigger) => runAutomaticBackup(config, trigger),
): () => void {
  const first = setTimeout(() => void runAutoBackupCheck('ON_START', run), AUTO_BACKUP_FIRST_RUN_MS)
  const hourly = setInterval(() => void runAutoBackupCheck('DAILY', run), AUTO_BACKUP_INTERVAL_MS)
  first.unref()
  hourly.unref()
  return () => {
    clearTimeout(first)
    clearInterval(hourly)
  }
}
