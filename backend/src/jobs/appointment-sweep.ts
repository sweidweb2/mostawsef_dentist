import { getLogger } from '../logging/index.js'
import { completePastAppointments } from '../modules/appointments/index.js'
import { isRestoreRunning } from '../modules/backups/index.js'
import { reportError } from '../modules/error-logs/index.js'

export const APPOINTMENT_SWEEP_INTERVAL_MS = 30 * 60 * 1000
/** Catch up soon after launch (the app may have been closed past many visits' end times). */
export const APPOINTMENT_SWEEP_FIRST_RUN_MS = 10_000

/** One sweep: past PENDING visits → COMPLETED. Never throws — failures are reported. */
export async function runAppointmentSweep(
  complete: () => Promise<number> = completePastAppointments,
): Promise<void> {
  // A restore is replacing the data: its result would be lost. The next run catches up.
  if (isRestoreRunning()) return
  try {
    const completed = await complete()
    if (completed > 0) {
      getLogger().info({ completed }, 'appointment sweep: marked past visits completed')
    }
  } catch (error) {
    await reportError(error, { source: 'JOB', meta: { job: 'appointment-sweep' } })
  }
}

/**
 * In-process 30-minute schedule (the desktop app has no cron / queue; nothing runs while it is
 * closed, so the first run catches up). Timers are unref'd so they never keep the process alive.
 * Returns a stop function for shutdown.
 */
export function startAppointmentSweep(
  complete: () => Promise<number> = completePastAppointments,
): () => void {
  const run = () => void runAppointmentSweep(complete)
  const first = setTimeout(run, APPOINTMENT_SWEEP_FIRST_RUN_MS)
  const every = setInterval(run, APPOINTMENT_SWEEP_INTERVAL_MS)
  first.unref()
  every.unref()
  return () => {
    clearTimeout(first)
    clearInterval(every)
  }
}
