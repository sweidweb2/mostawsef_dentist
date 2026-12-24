import { Router } from 'express'

import type { AppConfig } from '../../config/index.js'
import { createAuthenticate } from '../../middleware/authenticate.js'
import { createAuthRateLimiter, createAuthRefreshRateLimiter } from '../../middleware/rate-limit.js'
import { validate } from '../../middleware/validate.js'
import type { AuthController } from './auth.controller.js'
import {
  changePasswordBodySchema,
  loginBodySchema,
  recoverBodySchema,
  registerBodySchema,
  setupBodySchema,
} from './auth.schema.js'

export function createAuthRoutes(controller: AuthController, config: AppConfig): Router {
  const router = Router()
  const authLimiter = createAuthRateLimiter(config)
  const refreshLimiter = createAuthRefreshRateLimiter(config)

  router.post('/register', authLimiter, validate({ body: registerBodySchema }), controller.register)
  router.post('/login', authLimiter, validate({ body: loginBodySchema }), controller.login)
  // First run: the owner account (fixed email) gets the password chosen on the setup screen.
  router.get('/setup', controller.setupStatus)
  router.post('/setup', authLimiter, validate({ body: setupBodySchema }), controller.setup)
  router.post('/recover', authLimiter, validate({ body: recoverBodySchema }), controller.recover)
  router.post(
    '/change-password',
    authLimiter,
    createAuthenticate(config),
    validate({ body: changePasswordBodySchema }),
    controller.changePassword,
  )
  // The refresh token comes from the httpOnly cookie, not the body (CSRF: see auth.cookie.ts).
  router.post('/refresh', refreshLimiter, controller.refresh)
  router.post('/logout', refreshLimiter, controller.logout)

  return router
}
