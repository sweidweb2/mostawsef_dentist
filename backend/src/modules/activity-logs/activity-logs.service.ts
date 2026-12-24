import { toPage } from '../../../../shared/src/page.js'
import { notFound } from '../../errors/app-error.js'
import { getLogger, sanitizeMeta } from '../../logging/index.js'
import { getRequestContext } from '../../middleware/request-context.js'
import type {
  ActivityLogListRecord,
  ActivityLogRecord,
  ActivityLogsRepository,
} from './activity-logs.repository.js'
import type { ListActivityQuery } from './activity-logs.schema.js'
import {
  type ActivityLogDto,
  type ActivityLogger,
  type ActivityLogListDto,
  type ActivityStats,
  KEPT_ACTIONS,
  type Paginated,
} from './activity-logs.types.js'

const DAY_MS = 24 * 60 * 60 * 1000

export type ActivityLogsService = ActivityLogger & {
  list: (query: ListActivityQuery) => Promise<Paginated<ActivityLogListDto>>
  getById: (id: string) => Promise<ActivityLogDto>
  stats: () => Promise<ActivityStats>
  /**
   * Retention: rows older than `days` are deleted, except the clinic's record (`KEPT_ACTIONS`),
   * which is kept forever. Returns the number removed.
   */
  pruneOlderThan: (days: number) => Promise<number>
}

function toListDto(row: ActivityLogListRecord): ActivityLogListDto {
  return {
    id: row.id,
    action: row.action,
    entity: row.entity,
    entityId: row.entityId,
    outcome: row.outcome,
    ip: row.ip,
    requestId: row.requestId,
    createdAt: row.createdAt.toISOString(),
    user: row.user,
  }
}

function toDto(row: ActivityLogRecord): ActivityLogDto {
  return { ...toListDto(row), meta: row.meta, userAgent: row.userAgent }
}

export function createActivityLogsService(
  repository: ActivityLogsRepository,
  /** Injectable clock (tests). */
  now: () => Date = () => new Date(),
): ActivityLogsService {
  return {
    /** The engine: fills request info, sanitizes meta, stores. Failures are logged, never thrown. */
    async record(event) {
      const ctx = getRequestContext()
      try {
        await repository.create({
          action: event.action,
          entity: event.entity ?? null,
          entityId: event.entityId ?? null,
          outcome: event.outcome ?? 'SUCCESS',
          userId: event.userId !== undefined ? event.userId : (ctx?.userId ?? null),
          meta: sanitizeMeta(event.meta),
          ip: ctx?.ip ?? null,
          userAgent: ctx?.userAgent ?? null,
          requestId: ctx?.requestId ?? null,
        })
      } catch (error) {
        getLogger().error(
          { err: error instanceof Error ? error.name : 'unknown', action: event.action },
          'failed to write activity log',
        )
      }
    },

    async list(query) {
      const { items, total } = await repository.findPage(query)
      return toPage(items.map(toListDto), total, query)
    },

    async getById(id) {
      const row = await repository.findById(id)
      if (!row) throw notFound('Activity log not found', 'ACTIVITY_LOG_NOT_FOUND')
      return toDto(row)
    },

    async stats() {
      const counts = await repository.countStats(new Date(now().getTime() - DAY_MS))
      return {
        total: counts.total,
        last24h: counts.recent,
        failed24h: counts.recentFailed,
        activeUsers24h: counts.recentUsers,
        actions: counts.actions,
      }
    },

    async pruneOlderThan(days) {
      return repository.deleteOlderThan(new Date(now().getTime() - days * DAY_MS), KEPT_ACTIONS)
    },
  }
}
