import type { AppConfig } from '../../config/index.js'
import { createUsersController } from './users.controller.js'
import { createUsersRepository } from './users.repository.js'
import { createUsersRoutes } from './users.routes.js'
import { createUsersService } from './users.service.js'

export function createUsersModule(config: AppConfig) {
  const repository = createUsersRepository()
  const service = createUsersService(repository)
  const controller = createUsersController(service)
  return createUsersRoutes(controller, config)
}
