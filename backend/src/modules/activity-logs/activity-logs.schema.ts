import { z } from 'zod'

import { logListQuerySchema } from '../_shared/log-filters.schema.js'
import { ACTIVITY_OUTCOMES } from './activity-logs.types.js'

export const listActivityQuerySchema = logListQuerySchema({
  action: z.string().trim().min(1).max(100).optional(),
  outcome: z.enum(ACTIVITY_OUTCOMES).optional(),
  userId: z.string().trim().min(1).max(64).optional(),
})

export type ListActivityQuery = z.infer<typeof listActivityQuerySchema>
