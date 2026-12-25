import { between, containsText, pageArgs, prisma } from '../../database/index.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type { LogMeta } from '../../logging/index.js'
import type { ListActivityQuery } from './activity-logs.schema.js'
import type { ActivityOutcome } from './activity-logs.types.js'

export type CreateActivityRow = {
  userId: string | null
  action: string
  entity: string | null
  entityId: string | null
  outcome: ActivityOutcome
  meta: LogMeta | undefined
  ip: string | null
  userAgent: string | null
  requestId: string | null
}

/** A list row: everything but the heavy `meta` and `userAgent` (the detail view loads those). */
const activityListSelect = {
  id: true,
  action: true,
  entity: true,
  entityId: true,
  outcome: true,
  ip: true,
  requestId: true,
  createdAt: true,
  user: { select: { id: true, email: true, role: true } },
} satisfies Prisma.ActivityLogSelect

const activitySelect = {
  ...activityListSelect,
  meta: true,
  userAgent: true,
} satisfies Prisma.ActivityLogSelect

export type ActivityLogListRecord = Prisma.ActivityLogGetPayload<{
  select: typeof activityListSelect
}>

export type ActivityLogRecord = Prisma.ActivityLogGetPayload<{ select: typeof activitySelect }>

export type ActivityLogsRepository = {
  create: (row: CreateActivityRow) => Promise<void>
  /** Several rows in one INSERT. */
  createMany: (rows: CreateActivityRow[]) => Promise<void>
  findPage: (query: ListActivityQuery) => Promise<{ items: ActivityLogListRecord[]; total: number }>
  findById: (id: string) => Promise<ActivityLogRecord | null>
  countStats: (since: Date) => Promise<{
    total: number
    recent: number
    recentFailed: number
    recentUsers: number
    actions: string[]
  }>
  /** Deletes rows older than `before`, except those whose action is in `keep`. */
  deleteOlderThan: (before: Date, keep: readonly string[]) => Promise<number>
  /** Successful events after `since`, except actions starting with `ignoredPrefixes` (bar `counted`). */
  countSince: (
    since: Date,
    ignoredPrefixes: readonly string[],
    counted: readonly string[],
  ) => Promise<number>
}

function buildWhere(query: ListActivityQuery): Prisma.ActivityLogWhereInput {
  const where: Prisma.ActivityLogWhereInput = {}
  if (query.action) where.action = query.action
  if (query.outcome) where.outcome = query.outcome
  if (query.userId) where.userId = query.userId
  const createdAt = between(query.from, query.to)
  if (createdAt) where.createdAt = createdAt
  if (query.q) {
    const contains = containsText(query.q)
    where.OR = [
      { action: contains },
      { entity: contains },
      { entityId: contains },
      { requestId: contains },
      { ip: contains },
      { user: { email: contains } },
    ]
  }
  return where
}

export function createActivityLogsRepository(): ActivityLogsRepository {
  return {
    async create(row) {
      // sanitizeMeta output is plain JSON (primitives, arrays, objects).
      await prisma.activityLog.create({
        data: { ...row, meta: row.meta as Prisma.InputJsonObject | undefined },
      })
    },

    async createMany(rows) {
      await prisma.activityLog.createMany({
        data: rows.map((row) => ({ ...row, meta: row.meta as Prisma.InputJsonObject | undefined })),
      })
    },

    async findPage(query) {
      const where = buildWhere(query)
      const [items, total] = await Promise.all([
        prisma.activityLog.findMany({
          where,
          select: activityListSelect,
          orderBy: { createdAt: query.sort === 'oldest' ? 'asc' : 'desc' },
          ...pageArgs(query),
        }),
        prisma.activityLog.count({ where }),
      ])
      return { items, total }
    },

    findById: (id) => prisma.activityLog.findUnique({ where: { id }, select: activitySelect }),

    async countStats(since) {
      const recentWhere = { createdAt: { gte: since } }
      const [total, recent, recentFailed, users, actions] = await Promise.all([
        prisma.activityLog.count(),
        prisma.activityLog.count({ where: recentWhere }),
        prisma.activityLog.count({ where: { ...recentWhere, outcome: 'FAILURE' } }),
        prisma.activityLog.groupBy({
          by: ['userId'],
          where: { ...recentWhere, userId: { not: null } },
        }),
        prisma.activityLog.groupBy({ by: ['action'], orderBy: { action: 'asc' }, take: 200 }),
      ])
      return {
        total,
        recent,
        recentFailed,
        recentUsers: users.length,
        actions: actions.map((row) => row.action),
      }
    },

    countSince: (since, ignoredPrefixes, counted) =>
      prisma.activityLog.count({
        where: {
          createdAt: { gt: since },
          outcome: 'SUCCESS',
          OR: [
            { action: { in: [...counted] } },
            { NOT: ignoredPrefixes.map((prefix) => ({ action: { startsWith: prefix } })) },
          ],
        },
      }),

    async deleteOlderThan(before, keep) {
      const result = await prisma.activityLog.deleteMany({
        where: { createdAt: { lt: before }, action: { notIn: [...keep] } },
      })
      return result.count
    },
  }
}
