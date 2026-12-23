import type { Response } from 'express'

import type { Req } from '../../middleware/validate.js'
import type { PeriodQuery, SummaryQuery } from './accounting.schema.js'
import type { AccountingService } from './accounting.service.js'

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createAccountingController(service: AccountingService) {
  return {
    async summary(req: Req<{ query: SummaryQuery }>, res: Response) {
      res.status(200).json(await service.summary(req.query))
    },
    async period(req: Req<{ query: PeriodQuery }>, res: Response) {
      res.status(200).json(await service.period(req.query))
    },
  }
}

export type AccountingController = ReturnType<typeof createAccountingController>
