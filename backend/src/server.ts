import 'dotenv/config'

import pg from 'pg'

import { createApp } from './app.js'
import { loadConfig } from './config/index.js'
import { startMaintenance } from './jobs/maintenance.js'
import { getLogger } from './logging/index.js'

const config = loadConfig()
const logger = getLogger()
// Raw pg pool for lightweight checks (e.g. /health/db); Prisma keeps its own pool.
const pool = config.databaseUrl
  ? new pg.Pool({ connectionString: config.databaseUrl, max: 2 })
  : undefined
const app = createApp({ config, pool })
const stopMaintenance = config.databaseUrl ? startMaintenance(config) : undefined

const onListening = () => {
  logger.info({ host: config.host ?? '0.0.0.0', port: config.port }, 'API listening')
}
const server = config.host
  ? app.listen(config.port, config.host, onListening)
  : app.listen(config.port, onListening)

function shutdown(signal: string) {
  logger.info({ signal }, 'shutting down')
  stopMaintenance?.()
  server.close(() => {
    void Promise.allSettled([pool?.end()]).finally(() => {
      process.exit(0)
    })
  })
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
