import type { Response } from 'express'

import type { Req } from '../../middleware/validate.js'
import type { IdParams } from '../_shared/fields.schema.js'
import type {
  CreateSettlementBody,
  PeriodQuery,
  SettingsBody,
  SettlementsQuery,
  SummaryQuery,
  VoidSettlementBody,
} from './accounting.schema.js'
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
    async getSettings(_req: Req, res: Response) {
      res.status(200).json(await service.getSettings())
    },
    async updateSettings(req: Req<{ body: SettingsBody }>, res: Response) {
      res.status(200).json(await service.updateSettings(req.body))
    },
    async settlements(req: Req<{ query: SettlementsQuery }>, res: Response) {
      res.status(200).json(await service.settlements(req.query))
    },
    async getSettlement(req: Req<{ params: IdParams }>, res: Response) {
      res.status(200).json(await service.getSettlement(req.params.id))
    },
    async createSettlement(req: Req<{ body: CreateSettlementBody }>, res: Response) {
      res.status(201).json(await service.createSettlement(req.body))
    },
    async voidSettlement(req: Req<{ params: IdParams; body: VoidSettlementBody }>, res: Response) {
      res.status(200).json(await service.voidSettlement(req.params.id, req.body))
    },
  }
}

export type AccountingController = ReturnType<typeof createAccountingController>
