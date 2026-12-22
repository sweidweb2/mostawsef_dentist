import type { AppConfig } from '../config/index.js'
import { getLogger } from '../logging/index.js'
import { ActivityActions, logActivity, pruneActivityLogs } from '../modules/activity-logs/index.js'
import { pruneExpiredRefreshTokens } from '../modules/auth/index.js'
import { pruneErrorLogs, reportError } from '../modules/error-logs/index.js'

const DAY_MS = 24 * 60 * 60 * 1000
/** Let startup (migrations, first requests) settle before the first run. */
const FIRST_RUN_DELAY_MS = 60_000

/** One pass of housekeeping. Never throws — failures are reported and retried next run. */
export async function runMaintenance(config: AppConfig): Promise<void> {
  try {
    const pruned = {
      activityLogs: await pruneActivityLogs(config.logRetentionDays),
      errorLogs: await pruneErrorLogs(config.logRetentionDays),
      refreshTokens: await pruneExpiredRefreshTokens(config, new Date()),
    }
    getLogger().info(pruned, 'maintenance: pruned old rows')
    await logActivity({
      action: ActivityActions.SYSTEM_MAINTENANCE,
      userId: null,
      meta: { ...pruned, retentionDays: config.logRetentionDays },
    })
  } catch (error) {
    await reportError(error, { source: 'JOB', meta: { job: 'maintenance' } })
  }
}

/**
 * In-process daily schedule (the desktop app has no cron / queue). Timers are unref'd so they
 * never keep the process alive. Returns a stop function for shutdown.
 */
export function startMaintenance(config: AppConfig): () => void {
  const first = setTimeout(() => void runMaintenance(config), FIRST_RUN_DELAY_MS)
  const daily = setInterval(() => void runMaintenance(config), DAY_MS)
  first.unref()
  daily.unref()
  return () => {
    clearTimeout(first)
    clearInterval(daily)
  }
}
