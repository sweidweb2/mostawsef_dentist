import type { Response } from 'express'

import type { Req } from '../../middleware/validate.js'
import type { IdParams } from '../_shared/fields.schema.js'
import type {
  CreateCalendarBlockBody,
  DeleteCalendarBlockQuery,
  ListCalendarBlocksQuery,
  UpdateCalendarBlockBody,
} from './calendar-blocks.schema.js'
import type { CalendarBlocksService } from './calendar-blocks.service.js'

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createCalendarBlocksController(service: CalendarBlocksService) {
  return {
    async list(req: Req<{ query: ListCalendarBlocksQuery }>, res: Response) {
      res.status(200).json({ data: await service.list(req.query) })
    },
    async create(req: Req<{ body: CreateCalendarBlockBody }>, res: Response) {
      res.status(201).json(await service.create(req.body))
    },
    async update(req: Req<{ params: IdParams; body: UpdateCalendarBlockBody }>, res: Response) {
      res.status(200).json(await service.update(req.params.id, req.body))
    },
    async remove(req: Req<{ params: IdParams; query: DeleteCalendarBlockQuery }>, res: Response) {
      await service.remove(req.params.id, req.query)
      res.status(204).end()
    },
  }
}

export type CalendarBlocksController = ReturnType<typeof createCalendarBlocksController>
