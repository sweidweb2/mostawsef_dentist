import { between, containsText, pageArgs, prisma } from '../../database/index.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type { LogMeta } from '../../logging/index.js'
import type { ListErrorsQuery } from './error-logs.schema.js'
import type { ErrorSeverity, ErrorSource } from './error-logs.types.js'

export type CreateErrorRow = {
  source: ErrorSource
  severity: ErrorSeverity
  name: string | null
  code: string | null
  message: string
  stack: string | null
  path: string | null
  method: string | null
  status: number | null
  meta: LogMeta | undefined
  requestId: string | null
  userId: string | null
}

/** A list row: everything but the heavy `stack` and `meta` (the detail view loads those). */
const errorListSelect = {
  id: true,
  source: true,
  severity: true,
  name: true,
  code: true,
  message: true,
  path: true,
  method: true,
  status: true,
  requestId: true,
  userId: true,
  createdAt: true,
  resolvedAt: true,
  resolvedBy: { select: { id: true, email: true } },
} satisfies Prisma.ErrorLogSelect

const errorSelect = {
  ...errorListSelect,
  stack: true,
  meta: true,
} satisfies Prisma.ErrorLogSelect

export type ErrorLogListRecord = Prisma.ErrorLogGetPayload<{ select: typeof errorListSelect }>
export type ErrorLogRecord = Prisma.ErrorLogGetPayload<{ select: typeof errorSelect }>

export type ErrorLogsRepository = {
  create: (row: CreateErrorRow) => Promise<void>
  findPage: (query: ListErrorsQuery) => Promise<{ items: ErrorLogListRecord[]; total: number }>
  findById: (id: string) => Promise<ErrorLogRecord | null>
  /** `error_logs.userId` has no FK (rows outlive users) — looked up on the detail view only. */
  findUserRef: (userId: string) => Promise<{ id: string; email: string } | null>
  /** `resolvedById` null = reopen. */
  setResolved: (id: string, resolvedById: string | null) => Promise<ErrorLogRecord | null>
  countStats: (since: Date) => Promise<{
    total: number
    open: number
    openCritical: number
    recent: number
  }>
  deleteOlderThan: (before: Date) => Promise<number>
}

function buildWhere(query: ListErrorsQuery): Prisma.ErrorLogWhereInput {
  const where: Prisma.ErrorLogWhereInput = {}
  if (query.source) where.source = query.source
  if (query.severity) where.severity = query.severity
  if (query.state) where.resolvedAt = query.state === 'open' ? null : { not: null }
  const createdAt = between(query.from, query.to)
  if (createdAt) where.createdAt = createdAt
  if (query.q) {
    const contains = containsText(query.q)
    where.OR = [
      { message: contains },
      { code: contains },
      { name: contains },
      { path: contains },
      { requestId: contains },
    ]
  }
  return where
}

export function createErrorLogsRepository(): ErrorLogsRepository {
  return {
    async create(row) {
      // sanitizeMeta output is plain JSON (primitives, arrays, objects).
      await prisma.errorLog.create({
        data: { ...row, meta: row.meta as Prisma.InputJsonObject | undefined },
      })
    },

    async findPage(query) {
      const where = buildWhere(query)
      const [items, total] = await Promise.all([
        prisma.errorLog.findMany({
          where,
          select: errorListSelect,
          orderBy: { createdAt: query.sort === 'oldest' ? 'asc' : 'desc' },
          ...pageArgs(query),
        }),
        prisma.errorLog.count({ where }),
      ])
      return { items, total }
    },

    findById: (id) => prisma.errorLog.findUnique({ where: { id }, select: errorSelect }),

    findUserRef: (userId) =>
      prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true } }),

    async setResolved(id, resolvedById) {
      const result = await prisma.errorLog.updateMany({
        where: { id },
        data: { resolvedAt: resolvedById ? new Date() : null, resolvedById },
      })
      if (result.count === 0) return null
      return prisma.errorLog.findUnique({ where: { id }, select: errorSelect })
    },

    async countStats(since) {
      const [total, open, openCritical, recent] = await Promise.all([
        prisma.errorLog.count(),
        prisma.errorLog.count({ where: { resolvedAt: null } }),
        prisma.errorLog.count({ where: { resolvedAt: null, severity: 'CRITICAL' } }),
        prisma.errorLog.count({ where: { createdAt: { gte: since } } }),
      ])
      return { total, open, openCritical, recent }
    },

    async deleteOlderThan(before) {
      const result = await prisma.errorLog.deleteMany({ where: { createdAt: { lt: before } } })
      return result.count
    },
  }
}
