import { getActivityLogger } from '../activity-logs/index.js'
import { createWorksController } from './works.controller.js'
import { createWorksRepository } from './works.repository.js'
import { createWorksRoutes } from './works.routes.js'
import { createWorksService } from './works.service.js'

export function createWorksModule() {
  const service = createWorksService(createWorksRepository(), getActivityLogger())
  return createWorksRoutes(createWorksController(service))
}

/**
 * Public surface for modules that write works inside their own transaction (visits): the same
 * row lock, totals refresh and DTO mapping the works module uses.
 */
export {
  createWorkTx,
  lockWork,
  type PaymentWriteResult,
  toWork,
  type Tx,
  workInclude,
  writePaymentTx,
} from './works.repository.js'
export { workItemsSchema } from './works.schema.js'
export { PAYMENT_REFUSALS } from './works.service.js'
