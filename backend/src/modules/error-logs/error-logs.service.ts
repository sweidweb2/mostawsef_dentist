import { toPage } from '../../../../shared/src/page.js'
import { AppError, notFound } from '../../errors/app-error.js'
import { describeError } from '../../errors/error-sanitize.js'
import { getLogger, sanitizeMeta } from '../../logging/index.js'
import { getRequestContext, pathOnly } from '../../middleware/request-context.js'
import { ActivityActions, type ActivityLogger } from '../activity-logs/index.js'
import type {
  CreateErrorRow,
  ErrorLogListRecord,
  ErrorLogRecord,
  ErrorLogsRepository,
} from './error-logs.repository.js'
import type { ClientErrorBody, ListErrorsQuery } from './error-logs.schema.js'
import type {
  ErrorLogDto,
  ErrorLogListDto,
  ErrorReporter,
  ErrorSeverity,
  ErrorSource,
  ErrorStats,
  Paginated,
} from './error-logs.types.js'

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_STACK_LENGTH = 4000

export type ErrorLogsService = ErrorReporter & {
  reportClient: (body: ClientErrorBody) => Promise<void>
  list: (query: ListErrorsQuery) => Promise<Paginated<ErrorLogListDto>>
  getById: (id: string) => Promise<ErrorLogDto>
  setResolved: (id: string, resolved: boolean, actorId: string) => Promise<ErrorLogDto>
  stats: () => Promise<ErrorStats>
  /** Retention: rows older than `days` are deleted. Returns the number removed. */
  pruneOlderThan: (days: number) => Promise<number>
}

const PINO_LEVEL: Record<ErrorSeverity, 'warn' | 'error' | 'fatal'> = {
  WARNING: 'warn',
  ERROR: 'error',
  CRITICAL: 'fatal',
}

function defaultSeverity(source: ErrorSource): ErrorSeverity {
  return source === 'PROCESS' ? 'CRITICAL' : 'ERROR'
}

function toListDto(row: ErrorLogListRecord): ErrorLogListDto {
  return {
    id: row.id,
    source: row.source,
    severity: row.severity,
    name: row.name,
    code: row.code,
    message: row.message,
    path: row.path,
    method: row.method,
    status: row.status,
    requestId: row.requestId,
    userId: row.userId,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolvedBy: row.resolvedBy,
  }
}

function toDto(row: ErrorLogRecord): ErrorLogDto {
  return { ...toListDto(row), stack: row.stack, meta: row.meta }
}

const errorNotFound = () => notFound('Error log not found', 'ERROR_LOG_NOT_FOUND')

export function createErrorLogsService(
  repository: ErrorLogsRepository,
  activity?: ActivityLogger,
  /** Injectable clock (tests). */
  now: () => Date = () => new Date(),
): ErrorLogsService {
  /** Logs once to stdout, then stores. A failing store is logged, never thrown. */
  async function store(row: CreateErrorRow, err: unknown) {
    const log = getLogger()
    log[PINO_LEVEL[row.severity]](
      {
        err,
        source: row.source,
        code: row.code,
        status: row.status,
        requestId: row.requestId,
        path: row.path,
      },
      `${row.source.toLowerCase()} error: ${row.message}`,
    )
    try {
      await repository.create(row)
    } catch (error) {
      log.error(
        { err: error instanceof Error ? error.name : 'unknown' },
        'failed to write error log',
      )
    }
  }

  return {
    async report(error, report = {}) {
      const ctx = getRequestContext()
      const safe = describeError(error)
      const appError = error instanceof AppError ? error : null
      const source = report.source ?? 'API'
      await store(
        {
          source,
          severity: report.severity ?? defaultSeverity(source),
          name: safe.name,
          code: report.code ?? (appError ? String(appError.code) : null),
          message: safe.message,
          stack: safe.stack,
          path: report.path !== undefined ? report.path : (ctx?.path ?? null),
          method: report.method !== undefined ? report.method : (ctx?.method ?? null),
          status: report.status ?? appError?.status ?? null,
          meta: sanitizeMeta(report.meta),
          requestId: report.requestId !== undefined ? report.requestId : (ctx?.requestId ?? null),
          userId: report.userId !== undefined ? report.userId : (ctx?.userId ?? null),
        },
        safe,
      )
    },

    async reportClient(body) {
      const ctx = getRequestContext()
      const stack = [body.stack, body.componentStack && `Component stack:${body.componentStack}`]
        .filter(Boolean)
        .join('\n\n')
      await store(
        {
          source: 'CLIENT',
          severity: body.kind === 'render' ? 'ERROR' : 'WARNING',
          name: body.name ?? null,
          code: `CLIENT_${body.kind.toUpperCase()}`,
          message: body.message,
          stack: stack ? stack.slice(0, MAX_STACK_LENGTH) : null,
          path: body.route ? pathOnly(body.route) : null,
          method: null,
          status: null,
          meta: sanitizeMeta({ kind: body.kind, userAgent: ctx?.userAgent }),
          requestId: ctx?.requestId ?? null,
          userId: ctx?.userId ?? null,
        },
        { name: body.name, message: body.message },
      )
    },

    async list(query) {
      const { items, total } = await repository.findPage(query)
      return toPage(items.map(toListDto), total, query)
    },

    async getById(id) {
      const row = await repository.findById(id)
      if (!row) throw errorNotFound()
      const user = row.userId ? await repository.findUserRef(row.userId) : null
      return { ...toDto(row), user }
    },

    async setResolved(id, resolved, actorId) {
      const row = await repository.setResolved(id, resolved ? actorId : null)
      if (!row) throw errorNotFound()
      await activity?.record({
        action: resolved ? ActivityActions.ERROR_LOG_RESOLVE : ActivityActions.ERROR_LOG_REOPEN,
        entity: 'error-log',
        entityId: id,
      })
      return toDto(row)
    },

    async stats() {
      const counts = await repository.countStats(new Date(now().getTime() - DAY_MS))
      return {
        total: counts.total,
        open: counts.open,
        openCritical: counts.openCritical,
        last24h: counts.recent,
      }
    },

    async pruneOlderThan(days) {
      return repository.deleteOlderThan(new Date(now().getTime() - days * DAY_MS))
    },
  }
}
