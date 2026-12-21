import { Router } from 'express'
import type { Pool } from 'pg'

import { serviceUnavailable } from '../../errors/app-error.js'
import { ErrorCodes } from '../../errors/error-codes.js'
import type { HealthDbResponse, HealthResponse } from './health.schema.js'

/**
 * Liveness + DB readiness probes. Deliberately a single file: there is no business logic here,
 * so the usual controller → service → repository split would only add indirection.
 */
export function createHealthRoutes(pool?: Pool): Router {
  const router = Router()

  router.get('/', (_req, res) => {
    res.status(200).json({ ok: true } satisfies HealthResponse)
  })

  router.get('/db', async (_req, res) => {
    if (!pool) {
      throw serviceUnavailable(ErrorCodes.DB_NOT_CONFIGURED, 'Database is not configured')
    }
    const ok = await pool
      .query<{ ok: number }>('SELECT 1::int AS ok')
      .then((result) => result.rows[0]?.ok === 1)
      .catch(() => false)
    if (!ok) {
      throw serviceUnavailable(ErrorCodes.DB_UNAVAILABLE, 'Database is unavailable')
    }
    res.status(200).json({ ok: true, db: true } satisfies HealthDbResponse)
  })

  return router
}
