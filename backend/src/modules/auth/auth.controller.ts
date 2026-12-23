import type { Request, Response } from 'express'

import type { Req } from '../../middleware/validate.js'
import {
  assertCsrfHeader,
  clearRefreshCookie,
  readRefreshCookie,
  setRefreshCookie,
} from './auth.cookie.js'
import type { LoginBody, RegisterBody } from './auth.schema.js'
import type { AuthService } from './auth.service.js'
import type { LoginResponse, LoginResult } from './auth.types.js'

/** Sets the refresh cookie and returns the body: the user and the access token only. */
function signedIn(req: Pick<Request, 'secure'>, res: Response, result: LoginResult): LoginResponse {
  const { accessToken, refreshToken, refreshExpiresAt } = result.tokens
  setRefreshCookie(req, res, refreshToken, refreshExpiresAt)
  return { user: result.user, tokens: { accessToken } }
}

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createAuthController(service: AuthService) {
  return {
    async register(req: Req<{ body: RegisterBody }>, res: Response) {
      res.status(201).json(signedIn(req, res, await service.register(req.body)))
    },
    async login(req: Req<{ body: LoginBody }>, res: Response) {
      res.status(200).json(signedIn(req, res, await service.login(req.body)))
    },
    async refresh(req: Request, res: Response) {
      assertCsrfHeader(req)
      try {
        const tokens = await service.refreshTokens(readRefreshCookie(req))
        setRefreshCookie(req, res, tokens.refreshToken, tokens.refreshExpiresAt)
        res.status(200).json({ accessToken: tokens.accessToken })
      } catch (error) {
        // A refused refresh ends the session: drop the dead cookie too.
        clearRefreshCookie(req, res)
        throw error
      }
    },
    async logout(req: Request, res: Response) {
      assertCsrfHeader(req)
      await service.logout(readRefreshCookie(req))
      clearRefreshCookie(req, res)
      res.status(204).send()
    },
  }
}

export type AuthController = ReturnType<typeof createAuthController>
