import 'dotenv/config'

import pg from 'pg'

import { createApp } from './app.js'
import { loadConfig } from './config/index.js'
import { getLogger } from './logging/index.js'
import { closeRedis } from './redis/index.js'

const config = loadConfig()
const logger = getLogger()
// Raw pg pool for lightweight checks (e.g. /health/db); Prisma keeps its own pool.
const pool = config.databaseUrl
  ? new pg.Pool({ connectionString: config.databaseUrl, max: 2 })
  : undefined
const app = createApp({ config, pool })

const server = app.listen(config.port, () => {
  logger.info({ port: config.port }, 'API listening')
})

function shutdown(signal: string) {
  logger.info({ signal }, 'shutting down')
  server.close(() => {
    void Promise.allSettled([closeRedis(), pool?.end()]).finally(() => {
      process.exit(0)
    })
  })
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
