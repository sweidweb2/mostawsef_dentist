import path from 'node:path'
import cors from 'cors'
import express, { type Express } from 'express'
import helmet from 'helmet'
import type { Pool } from 'pg'

import { type AppConfig, loadConfig } from './config/index.js'
import { errorHandler, notFoundHandler } from './errors/error.middleware.js'
import { createHostAllowlist } from './middleware/host-allowlist.js'
import { createLocalAccessGuard } from './middleware/local-access.js'
import { createApiRateLimiter } from './middleware/rate-limit.js'
import { bindRequestContext, requestContext } from './middleware/request-context.js'
import { createRequestLogger } from './middleware/request-logger.js'
import { createV1Router } from './routes/v1.js'

export type AppDeps = {
  config?: AppConfig
  pool?: Pool
}

export function createApp(deps: AppDeps = {}) {
  const config = deps.config ?? loadConfig()
  const app = express()

  if (config.trustProxy) {
    app.set('trust proxy', 1)
  }

  app.use(createHostAllowlist(config.allowedHosts))
  app.use(requestContext)
  app.use(createRequestLogger())
  // After the access log, so rejected callers still show up in api.log.
  app.use(createLocalAccessGuard(config.localAccessToken))
  app.use(helmet())
  app.use(
    cors({
      origin: config.corsOrigins,
      credentials: true,
    }),
  )
  // Rate-limit before parsing: a request that fails JSON parsing must still count.
  app.use(createApiRateLimiter(config))
  app.use(express.json({ limit: config.jsonBodyLimit }))
  // After body parsing (its stream callbacks would drop the async context).
  app.use(bindRequestContext)

  app.use('/api/v1', createV1Router({ pool: deps.pool, config }))

  if (config.staticDir) {
    serveFrontend(app, config.staticDir)
  }

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}

/**
 * Serve a built SPA (e.g. `frontend/dist`) from the same origin as the API.
 * Unknown GET routes outside `/api` fall back to `index.html` for client-side routing.
 */
function serveFrontend(app: Express, staticDir: string) {
  const root = path.resolve(staticDir)
  const hashedAssets = path.join(root, 'assets') + path.sep
  app.use(
    express.static(root, {
      index: 'index.html',
      // Same policy as frontend/nginx.conf: Vite fingerprints `assets/` → cache forever;
      // everything else (index.html) revalidates so a new version is picked up at once.
      setHeaders: (res, file) => {
        res.setHeader('Cache-Control', file.startsWith(hashedAssets) ? IMMUTABLE : NO_CACHE)
      },
    }),
  )
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/') || !req.accepts('html')) {
      next()
      return
    }
    res.setHeader('Cache-Control', NO_CACHE)
    res.sendFile(path.join(root, 'index.html'))
  })
}

const IMMUTABLE = 'public, max-age=31536000, immutable'
const NO_CACHE = 'no-cache'
