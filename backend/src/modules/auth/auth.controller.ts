import type { Response } from 'express'

import type { Req } from '../../middleware/validate.js'
import type { LoginBody, RefreshBody, RegisterBody } from './auth.schema.js'
import type { AuthService } from './auth.service.js'

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createAuthController(service: AuthService) {
  return {
    async register(req: Req<{ body: RegisterBody }>, res: Response) {
      res.status(201).json(await service.register(req.body))
    },
    async login(req: Req<{ body: LoginBody }>, res: Response) {
      res.status(200).json(await service.login(req.body))
    },
    async refresh(req: Req<{ body: RefreshBody }>, res: Response) {
      res.status(200).json(await service.refreshTokens(req.body))
    },
    async logout(req: Req<{ body: RefreshBody }>, res: Response) {
      await service.logout(req.body)
      res.status(204).send()
    },
  }
}

export type AuthController = ReturnType<typeof createAuthController>
