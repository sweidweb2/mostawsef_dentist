import { toPage } from '../../../../shared/src/page.js'
import { notFound } from '../../errors/app-error.js'
import { getLogger, sanitizeMeta } from '../../logging/index.js'
import { getRequestContext } from '../../middleware/request-context.js'
import type {
  ActivityLogListRecord,
  ActivityLogRecord,
  ActivityLogsRepository,
  CreateActivityRow,
} from './activity-logs.repository.js'
import type { ListActivityQuery } from './activity-logs.schema.js'
import {
  type ActivityEvent,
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
  /**
   * Clinic data changes recorded after `since` (every write is logged): sign-ins, jobs, error
   * triage and backups themselves don't count — a restore does. Drives "back up only if changed".
   */
  countDataChangesSince: (since: Date) => Promise<number>
}

/** Activity that doesn't change the clinic's data. */
const NO_DATA_CHANGE_PREFIXES = ['auth.', 'system.', 'error-log.', 'backup.'] as const
/** …except a restore, which replaces it. */
const DATA_CHANGING_BACKUP_ACTIONS = ['backup.restore'] as const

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

/** The engine's row for an event: request info filled in, meta sanitized. */
function toRow(event: ActivityEvent): CreateActivityRow {
  const ctx = getRequestContext()
  return {
    action: event.action,
    entity: event.entity ?? null,
    entityId: event.entityId ?? null,
    outcome: event.outcome ?? 'SUCCESS',
    userId: event.userId !== undefined ? event.userId : (ctx?.userId ?? null),
    meta: sanitizeMeta(event.meta),
    ip: ctx?.ip ?? null,
    userAgent: ctx?.userAgent ?? null,
    requestId: ctx?.requestId ?? null,
  }
}

function logFailure(error: unknown, action: string) {
  getLogger().error(
    { err: error instanceof Error ? error.name : 'unknown', action },
    'failed to write activity log',
  )
}

export function createActivityLogsService(
  repository: ActivityLogsRepository,
  /** Injectable clock (tests). */
  now: () => Date = () => new Date(),
): ActivityLogsService {
  return {
    /** The engine: fills request info, sanitizes meta, stores. Failures are logged, never thrown. */
    async record(event) {
      try {
        await repository.create(toRow(event))
      } catch (error) {
        logFailure(error, event.action)
      }
    },

    /** Same rows as one `record` per event, in one INSERT. Never throws. */
    async recordMany(events) {
      if (events.length === 0) return
      try {
        await repository.createMany(events.map(toRow))
      } catch (error) {
        logFailure(error, events[0]!.action)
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

    countDataChangesSince: (since) =>
      repository.countSince(since, NO_DATA_CHANGE_PREFIXES, DATA_CHANGING_BACKUP_ACTIONS),
  }
}
