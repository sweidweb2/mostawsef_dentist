import type { RequestHandler } from 'express'
import rateLimit from 'express-rate-limit'

import type { AppConfig } from '../config/index.js'
import { ErrorCodes } from '../errors/error-codes.js'

const rateLimitHandler: RequestHandler = (_req, res) => {
  res.status(429).json({
    code: ErrorCodes.RATE_LIMITED,
    message: 'Too many requests',
  })
}

/**
 * General API limiter. Skipped in test (stable suites) and development (one developer whose
 * browser, tools and test runs all share 127.0.0.1 — a clinic screen alone makes dozens of calls).
 * Only the cheap liveness probe is exempt — `/health/db` hits the database and stays limited.
 * The login limiters below stay on everywhere except test.
 */
export function createApiRateLimiter(config: AppConfig) {
  return rateLimit({
    windowMs: config.rateLimitWindowMs,
    limit: config.rateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) =>
      config.env === 'test' || config.env === 'development' || req.path === '/api/v1/health',
    handler: rateLimitHandler,
  })
}

/** Strict limiter for credential endpoints (login, register) — brute-force resistance. */
export function createAuthRateLimiter(config: AppConfig) {
  return rateLimit({
    windowMs: config.authRateLimitWindowMs,
    limit: config.authRateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => config.env === 'test',
    handler: rateLimitHandler,
  })
}

/**
 * Looser limiter for token refresh / logout. These carry no password, and every signed-in user
 * refreshes routinely — sharing the strict bucket would lock out a whole clinic behind one IP.
 */
export function createAuthRefreshRateLimiter(config: AppConfig) {
  return rateLimit({
    windowMs: config.authRateLimitWindowMs,
    limit: config.authRefreshRateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => config.env === 'test',
    handler: rateLimitHandler,
  })
}

/** Client crash reports (public endpoint): enough for real crashes, not for flooding the table. */
export function createClientErrorRateLimiter(config: AppConfig) {
  return rateLimit({
    windowMs: config.rateLimitWindowMs,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => config.env === 'test',
    handler: rateLimitHandler,
  })
}
