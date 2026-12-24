import 'dotenv/config'

import pg from 'pg'

import { createApp } from './app.js'
import { loadConfig } from './config/index.js'
import { startAppointmentSweep } from './jobs/appointment-sweep.js'
import { startAutoBackups } from './jobs/auto-backup.js'
import { startMaintenance } from './jobs/maintenance.js'
import { getLogger } from './logging/index.js'
import { recoverInterruptedBackups } from './modules/backups/index.js'
import { reportError } from './modules/error-logs/index.js'

const config = loadConfig()
const logger = getLogger()
// Raw pg pool for lightweight checks (e.g. /health/db); Prisma keeps its own pool.
const pool = config.databaseUrl
  ? new pg.Pool({ connectionString: config.databaseUrl, max: 2 })
  : undefined
const app = createApp({ config, pool })
const stopMaintenance = config.databaseUrl ? startMaintenance(config) : undefined
const stopAppointmentSweep = config.databaseUrl ? startAppointmentSweep() : undefined
const stopAutoBackups =
  config.databaseUrl && config.backupDir ? startAutoBackups(config) : undefined
if (config.databaseUrl && config.backupDir) {
  // A backup left "Running" by the previous run (the app stopped mid-backup) shows as failed now.
  void recoverInterruptedBackups(config).catch((error: unknown) =>
    reportError(error, { source: 'JOB', meta: { job: 'recover-interrupted-backups' } }),
  )
}

const onListening = () => {
  logger.info({ host: config.host ?? '0.0.0.0', port: config.port }, 'API listening')
}
const server = config.host
  ? app.listen(config.port, config.host, onListening)
  : app.listen(config.port, onListening)

function shutdown(signal: string) {
  logger.info({ signal }, 'shutting down')
  stopMaintenance?.()
  stopAppointmentSweep?.()
  stopAutoBackups?.()
  server.close(() => {
    void Promise.allSettled([pool?.end()]).finally(() => {
      process.exit(0)
    })
  })
}

// Last-resort handlers: report to the system-error engine (stdout + error_logs when a DB exists).
process.on('unhandledRejection', (reason) => {
  void reportError(reason, { source: 'PROCESS', meta: { event: 'unhandledRejection' } })
})
process.on('uncaughtException', (error) => {
  // State is unknown after an uncaught exception: record it, then exit as Node would by default
  // (the desktop shell then shows its "local service stopped" page).
  void reportError(error, { source: 'PROCESS', meta: { event: 'uncaughtException' } }).finally(() =>
    process.exit(1),
  )
})

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
