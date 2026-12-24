import type { Request, Response } from 'express'

import { unauthorized } from '../../errors/app-error.js'
import type { Req } from '../../middleware/validate.js'
import {
  assertCsrfHeader,
  clearRefreshCookie,
  readRefreshCookie,
  setRefreshCookie,
} from './auth.cookie.js'
import type {
  ChangePasswordBody,
  LoginBody,
  RecoverBody,
  RegisterBody,
  SetupBody,
} from './auth.schema.js'
import type { AuthService } from './auth.service.js'
import type { LoginResponse, LoginResult, RecoveryResponse, RecoveryResult } from './auth.types.js'

/** Sets the refresh cookie and returns the body: the user and the access token only. */
function signedIn(req: Pick<Request, 'secure'>, res: Response, result: LoginResult): LoginResponse {
  const { accessToken, refreshToken, refreshExpiresAt } = result.tokens
  setRefreshCookie(req, res, refreshToken, refreshExpiresAt)
  return { user: result.user, tokens: { accessToken } }
}

/** As `signedIn`, plus the new one-time recovery code (shown once by the client). */
function signedInWithCode(
  req: Pick<Request, 'secure'>,
  res: Response,
  result: RecoveryResult,
): RecoveryResponse {
  return { ...signedIn(req, res, result), recoveryCode: result.recoveryCode }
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
    async setupStatus(_req: Request, res: Response) {
      res.status(200).json(await service.getSetupStatus())
    },
    async setup(req: Req<{ body: SetupBody }>, res: Response) {
      res.status(201).json(signedInWithCode(req, res, await service.setupOwner(req.body)))
    },
    async changePassword(req: Req<{ body: ChangePasswordBody }>, res: Response) {
      if (!req.user) throw unauthorized()
      res.status(200).json(signedIn(req, res, await service.changePassword(req.user.id, req.body)))
    },
    async recover(req: Req<{ body: RecoverBody }>, res: Response) {
      res.status(200).json(signedInWithCode(req, res, await service.recoverPassword(req.body)))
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
