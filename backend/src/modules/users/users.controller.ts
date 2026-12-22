import type { Response } from 'express'

import type { AuthActor } from '../../authz/index.js'
import { unauthorized } from '../../errors/app-error.js'
import type { Req } from '../../middleware/validate.js'
import type { CreateUserBody, UpdateUserBody } from './users.schema.js'
import type { UsersService } from './users.service.js'

type IdParams = { id: string }

function requireActor(req: Req): AuthActor {
  if (!req.user) throw unauthorized()
  return { id: req.user.id, roles: req.user.roles }
}

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createUsersController(service: UsersService) {
  return {
    async list(_req: Req, res: Response) {
      res.status(200).json({ data: await service.listUsers() })
    },
    async getById(req: Req<{ params: IdParams }>, res: Response) {
      res.status(200).json(await service.assertAccessible(req.params.id, requireActor(req)))
    },
    async create(req: Req<{ body: CreateUserBody }>, res: Response) {
      res.status(201).json(await service.createUser(req.body))
    },
    async update(req: Req<{ params: IdParams; body: UpdateUserBody }>, res: Response) {
      res.status(200).json(await service.updateUser(req.params.id, req.body, requireActor(req)))
    },
    async deactivate(req: Req<{ params: IdParams }>, res: Response) {
      res.status(200).json(await service.deactivateUser(req.params.id, requireActor(req)))
    },
  }
}

export type UsersController = ReturnType<typeof createUsersController>
