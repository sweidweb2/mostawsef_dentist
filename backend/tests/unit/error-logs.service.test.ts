import { describe, expect, it, vi } from 'vitest'

import { AppError } from '../../src/errors/app-error.js'
import type { ActivityLogger } from '../../src/modules/activity-logs/index.js'
import type {
  CreateErrorRow,
  ErrorLogRecord,
  ErrorLogsRepository,
} from '../../src/modules/error-logs/error-logs.repository.js'
import { createErrorLogsService } from '../../src/modules/error-logs/error-logs.service.js'

const record: ErrorLogRecord = {
  id: 'e1',
  source: 'API',
  severity: 'ERROR',
  name: 'Error',
  code: 'INTERNAL_ERROR',
  message: 'boom',
  stack: null,
  path: '/api/v1/x',
  method: 'GET',
  status: 500,
  meta: null,
  requestId: 'r1',
  userId: 'u1',
  createdAt: new Date('2026-12-22T10:00:00.000Z'),
  resolvedAt: null,
  resolvedBy: null,
}

function fakeRepository(overrides: Partial<ErrorLogsRepository> = {}) {
  const rows: CreateErrorRow[] = []
  const repository: ErrorLogsRepository = {
    create: async (row) => {
      rows.push(row)
    },
    findPage: async () => ({ items: [], total: 0 }),
    findById: async () => null,
    findUserRef: async (id) => ({ id, email: 'owner@clinic.test' }),
    setResolved: async () => null,
    countStats: async () => ({ total: 5, open: 3, openCritical: 1, recent: 2 }),
    deleteOlderThan: async () => 0,
    ...overrides,
  }
  return { repository, rows }
}

describe('system-error engine (report)', () => {
  it('takes code and status from an AppError', async () => {
    const { repository, rows } = fakeRepository()
    const service = createErrorLogsService(repository)

    await service.report(new AppError('DB_UNAVAILABLE', 'Database unavailable', 503))

    expect(rows[0]).toMatchObject({
      source: 'API',
      severity: 'ERROR',
      name: 'AppError',
      code: 'DB_UNAVAILABLE',
      message: 'Database unavailable',
      status: 503,
    })
  })

  it('defaults PROCESS errors to CRITICAL and accepts non-Error values', async () => {
    const { repository, rows } = fakeRepository()
    const service = createErrorLogsService(repository)

    await service.report('a string was thrown', { source: 'PROCESS' })

    expect(rows[0]).toMatchObject({
      source: 'PROCESS',
      severity: 'CRITICAL',
      name: 'NonError',
      message: 'Non-error value thrown',
    })
  })

  it('keeps only the class + code of Prisma errors (their messages quote data)', async () => {
    const { repository, rows } = fakeRepository()
    const service = createErrorLogsService(repository)
    const prismaError = Object.assign(new Error('Unique failed on value "Jane Doe"'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    })

    await service.report(prismaError)

    expect(rows[0]!.message).toBe('PrismaClientKnownRequestError P2002')
    expect(rows[0]!.stack ?? '').not.toContain('Jane Doe')
  })

  it('never throws when the store fails', async () => {
    const create = vi.fn().mockRejectedValue(new Error('db down'))
    const service = createErrorLogsService(fakeRepository({ create }).repository)
    await expect(service.report(new Error('x'))).resolves.toBeUndefined()
  })
})

describe('client crash reports', () => {
  it('stores a render crash as a CLIENT error with the route path only', async () => {
    const { repository, rows } = fakeRepository()
    const service = createErrorLogsService(repository)

    await service.reportClient({
      kind: 'render',
      name: 'TypeError',
      message: 'x is undefined',
      stack: 'TypeError: x is undefined\n    at Page',
      componentStack: '\n    at Page',
      route: '/activity-logs?q=jane',
    })

    expect(rows[0]).toMatchObject({
      source: 'CLIENT',
      severity: 'ERROR',
      code: 'CLIENT_RENDER',
      path: '/activity-logs',
      meta: { kind: 'render' },
    })
    expect(rows[0]!.stack).toContain('Component stack:')
  })

  it('stores unhandled errors / rejections as warnings', async () => {
    const { repository, rows } = fakeRepository()
    await createErrorLogsService(repository).reportClient({ kind: 'rejection', message: 'nope' })
    expect(rows[0]).toMatchObject({ severity: 'WARNING', code: 'CLIENT_REJECTION' })
  })
})

describe('error logs service (read / resolve)', () => {
  it('resolves an error and records the activity', async () => {
    const setResolved = vi.fn(async () => ({
      ...record,
      resolvedAt: new Date('2026-12-22T11:00:00.000Z'),
      resolvedBy: { id: 'u1', email: 'owner@clinic.test' },
    }))
    const activity: ActivityLogger = { record: vi.fn(async () => undefined) }
    const service = createErrorLogsService(fakeRepository({ setResolved }).repository, activity)

    const dto = await service.setResolved('e1', true, 'u1')

    expect(setResolved).toHaveBeenCalledWith('e1', 'u1')
    expect(dto.resolvedAt).toBe('2026-12-22T11:00:00.000Z')
    expect(activity.record).toHaveBeenCalledWith({
      action: 'error-log.resolve',
      entity: 'error-log',
      entityId: 'e1',
    })
  })

  it('reopens with a null resolver', async () => {
    const setResolved = vi.fn(async () => record)
    const service = createErrorLogsService(fakeRepository({ setResolved }).repository)
    await service.setResolved('e1', false, 'u1')
    expect(setResolved).toHaveBeenCalledWith('e1', null)
  })

  it('throws ERROR_LOG_NOT_FOUND for an unknown id', async () => {
    const service = createErrorLogsService(fakeRepository().repository)
    await expect(service.getById('x')).rejects.toMatchObject({ code: 'ERROR_LOG_NOT_FOUND' })
    await expect(service.setResolved('x', true, 'u1')).rejects.toMatchObject({ status: 404 })
  })

  it('adds the reporting user on the detail view', async () => {
    const service = createErrorLogsService(
      fakeRepository({ findById: async () => record }).repository,
    )
    await expect(service.getById('e1')).resolves.toMatchObject({
      id: 'e1',
      createdAt: '2026-12-22T10:00:00.000Z',
      user: { id: 'u1', email: 'owner@clinic.test' },
    })
  })

  it('maps stats', async () => {
    const service = createErrorLogsService(fakeRepository().repository)
    await expect(service.stats()).resolves.toEqual({
      total: 5,
      open: 3,
      openCritical: 1,
      last24h: 2,
    })
  })
})
