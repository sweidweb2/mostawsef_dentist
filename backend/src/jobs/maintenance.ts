import type { AppConfig } from '../config/index.js'
import { getLogger } from '../logging/index.js'
import { pruneExpiredRefreshTokens } from '../modules/auth/index.js'
import { getLoggingService } from '../modules/logging/index.js'

const DAY_MS = 24 * 60 * 60 * 1000
/** Let startup (migrations, first requests) settle before the first run. */
const FIRST_RUN_DELAY_MS = 60_000

/** One pass of housekeeping. Never throws — failures are logged and retried next run. */
export async function runMaintenance(config: AppConfig): Promise<void> {
  const log = getLogger()
  try {
    const logs = await getLoggingService().pruneOlderThan(config.logRetentionDays)
    const tokens = await pruneExpiredRefreshTokens(config, new Date())
    log.info({ ...logs, refreshTokens: tokens }, 'maintenance: pruned old rows')
  } catch (error) {
    log.error({ err: error instanceof Error ? error.name : 'unknown' }, 'maintenance failed')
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
