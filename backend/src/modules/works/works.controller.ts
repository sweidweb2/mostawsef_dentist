import type { Response } from 'express'

import type { Req } from '../../middleware/validate.js'
import type { IdParams } from '../_shared/fields.schema.js'
import type {
  CreatePaymentBody,
  CreateWorkBody,
  DeleteWorkQuery,
  ListPaymentsQuery,
  ListWorksQuery,
  PatientTeethQuery,
  ToothHistoryQuery,
  UpdatePaymentBody,
  UpdateWorkBody,
} from './works.schema.js'
import type { WorksService } from './works.service.js'

type PaymentParams = IdParams & { paymentId: string }

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createWorksController(service: WorksService) {
  return {
    async list(req: Req<{ query: ListWorksQuery }>, res: Response) {
      res.status(200).json(await service.list(req.query))
    },
    async patientTeeth(req: Req<{ query: PatientTeethQuery }>, res: Response) {
      res.status(200).json(await service.patientTeeth(req.query))
    },
    async toothHistory(req: Req<{ query: ToothHistoryQuery }>, res: Response) {
      res.status(200).json(await service.toothHistory(req.query))
    },
    async getById(req: Req<{ params: IdParams }>, res: Response) {
      res.status(200).json(await service.getById(req.params.id))
    },
    async timeline(req: Req<{ params: IdParams }>, res: Response) {
      res.status(200).json(await service.timeline(req.params.id))
    },
    async create(req: Req<{ body: CreateWorkBody }>, res: Response) {
      res.status(201).json(await service.create(req.body))
    },
    async update(req: Req<{ params: IdParams; body: UpdateWorkBody }>, res: Response) {
      res.status(200).json(await service.update(req.params.id, req.body))
    },
    async remove(req: Req<{ params: IdParams; query: DeleteWorkQuery }>, res: Response) {
      await service.remove(req.params.id, req.query)
      res.status(204).end()
    },
    async listPayments(req: Req<{ params: IdParams; query: ListPaymentsQuery }>, res: Response) {
      res.status(200).json(await service.listPayments(req.params.id, req.query))
    },
    async createPayment(req: Req<{ params: IdParams; body: CreatePaymentBody }>, res: Response) {
      res.status(201).json(await service.createPayment(req.params.id, req.body))
    },
    async updatePayment(
      req: Req<{ params: PaymentParams; body: UpdatePaymentBody }>,
      res: Response,
    ) {
      const { id, paymentId } = req.params
      res.status(200).json(await service.updatePayment(id, paymentId, req.body))
    },
    async removePayment(req: Req<{ params: PaymentParams }>, res: Response) {
      res.status(200).json(await service.removePayment(req.params.id, req.params.paymentId))
    },
  }
}

export type WorksController = ReturnType<typeof createWorksController>
