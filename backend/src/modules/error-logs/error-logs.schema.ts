import { z } from 'zod'

import { logListQuerySchema } from '../_shared/log-filters.schema.js'
import { ERROR_SEVERITIES, ERROR_SOURCES, ERROR_STATES } from './error-logs.types.js'

export const listErrorsQuerySchema = logListQuerySchema({
  source: z.enum(ERROR_SOURCES).optional(),
  severity: z.enum(ERROR_SEVERITIES).optional(),
  state: z.enum(ERROR_STATES).optional(),
})

export const updateErrorBodySchema = z.strictObject({ resolved: z.boolean() })

/** A crash reported by the web client (untrusted: everything is capped). */
export const clientErrorBodySchema = z.strictObject({
  kind: z.enum(['render', 'error', 'rejection']),
  name: z.string().trim().max(100).optional(),
  message: z.string().trim().min(1).max(500),
  stack: z.string().max(4000).optional(),
  componentStack: z.string().max(2000).optional(),
  /** Client route, path only. */
  route: z.string().trim().max(300).optional(),
})

export type ListErrorsQuery = z.infer<typeof listErrorsQuerySchema>
export type UpdateErrorBody = z.infer<typeof updateErrorBodySchema>
export type ClientErrorBody = z.infer<typeof clientErrorBodySchema>
