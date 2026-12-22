import { z } from 'zod'

import { LOG_SORTS } from '../../../../shared/src/logs.js'
import { paginationQuerySchema } from './pagination.schema.js'

/** Shared by the log list endpoints: page/limit, free-text search, a `from`/`to` window, sort. */
const logListShape = {
  ...paginationQuerySchema.shape,
  q: z.string().trim().max(100).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  sort: z.enum(LOG_SORTS).default('newest'),
}

/** Builds a log list query schema from the shared fields plus the log's own filters. */
export function logListQuerySchema<T extends z.ZodRawShape>(filters: T) {
  return z.object({ ...logListShape, ...filters }).refine(
    (v) => {
      const { from, to } = v as { from?: Date; to?: Date }
      return !from || !to || from <= to
    },
    {
      message: '`from` must be before `to`',
      path: ['from'],
    },
  )
}

export const logIdParamsSchema = z.object({ id: z.string().trim().min(1).max(64) })

export type LogIdParams = z.infer<typeof logIdParamsSchema>
