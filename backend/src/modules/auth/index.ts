import type { AppConfig } from '../../config/index.js'
import { loadConfig } from '../../config/index.js'
import { getActivityLogger } from '../activity-logs/index.js'
import { createAuthController } from './auth.controller.js'
import { createAuthRepository } from './auth.repository.js'
import { createAuthRoutes } from './auth.routes.js'
import { type AuthService, createAuthService } from './auth.service.js'

function buildAuthService(config: AppConfig): AuthService {
  return createAuthService(createAuthRepository(), config, getActivityLogger())
}

export function createAuthModule(config: AppConfig = loadConfig()) {
  const controller = createAuthController(buildAuthService(config))
  return createAuthRoutes(controller, config)
}

/** Public housekeeping entry (daily maintenance): delete refresh tokens that expired before `before`. */
export function pruneExpiredRefreshTokens(config: AppConfig, before: Date): Promise<number> {
  return buildAuthService(config).pruneExpiredRefreshTokens(before)
}
