import type { Request, Response } from 'express'
import { describe, expect, it, vi } from 'vitest'

import { AppError } from '../../src/errors/app-error.js'
import { bindRequestContext } from '../../src/middleware/request-context.js'
import type {
  ActivityLogsRepository,
  CreateActivityRow,
} from '../../src/modules/activity-logs/activity-logs.repository.js'
import { createActivityLogsService } from '../../src/modules/activity-logs/activity-logs.service.js'
import { ActivityActions } from '../../src/modules/activity-logs/activity-logs.types.js'

function fakeRepository(overrides: Partial<ActivityLogsRepository> = {}) {
  const rows: CreateActivityRow[] = []
  const repository: ActivityLogsRepository = {
    create: async (row) => {
      rows.push(row)
    },
    createMany: async (many) => {
      rows.push(...many)
    },
    findPage: async () => ({ items: [], total: 0 }),
    findById: async () => null,
    countStats: async () => ({
      total: 9,
      recent: 4,
      recentFailed: 1,
      recentUsers: 2,
      actions: ['a'],
    }),
    deleteOlderThan: async () => 3,
    countSince: async () => 0,
    ...overrides,
  }
  return { repository, rows }
}

/** Runs `fn` inside the request context, as route handlers do. */
function inRequest(req: Partial<Request>, fn: () => Promise<void>): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = {
      method: 'POST',
      originalUrl: '/api/v1/doctors?q=secret',
      ip: '127.0.0.1',
      header: (name: string) => (name === 'user-agent' ? 'test-agent' : undefined),
      ...req,
    } as unknown as Request
    bindRequestContext(request, {} as Response, () => {
      fn().then(resolve, reject)
    })
  })
}

describe('activity engine (record)', () => {
  it('fills user, ip, user agent and request id from the request context', async () => {
    const { repository, rows } = fakeRepository()
    const service = createActivityLogsService(repository)

    await inRequest({ requestId: 'req-1', user: { id: 'u1', roles: ['SUPER'] } }, () =>
      service.record({ action: ActivityActions.DOCTOR_CREATE, entity: 'doctor', entityId: 'd1' }),
    )

    expect(rows[0]).toMatchObject({
      action: 'doctor.create',
      entity: 'doctor',
      entityId: 'd1',
      outcome: 'SUCCESS',
      userId: 'u1',
      ip: '127.0.0.1',
      userAgent: 'test-agent',
      requestId: 'req-1',
    })
  })

  it('lets an explicit userId (even null) win over the signed-in user', async () => {
    const { repository, rows } = fakeRepository()
    const service = createActivityLogsService(repository)

    await inRequest({ user: { id: 'u1', roles: ['SUPER'] } }, () =>
      service.record({ action: ActivityActions.AUTH_LOGIN, userId: null, outcome: 'FAILURE' }),
    )

    expect(rows[0]).toMatchObject({ userId: null, outcome: 'FAILURE' })
  })

  it('works outside a request and sanitizes meta', async () => {
    const { repository, rows } = fakeRepository()
    const service = createActivityLogsService(repository)

    await service.record({
      action: ActivityActions.SYSTEM_MAINTENANCE,
      meta: { pruned: 2, token: 'secret' },
    })

    expect(rows[0]).toMatchObject({ userId: null, ip: null, requestId: null, meta: { pruned: 2 } })
  })

  it('prunes old rows but keeps the clinic record (money, visits, patients) forever', async () => {
    const deleteOlderThan = vi.fn(async () => 3)
    const now = new Date('2026-12-24T12:00:00Z')
    const service = createActivityLogsService(
      fakeRepository({ deleteOlderThan }).repository,
      () => now,
    )

    expect(await service.pruneOlderThan(90)).toBe(3)
    const [before, keep] = deleteOlderThan.mock.calls[0] as unknown as [Date, string[]]
    expect(before).toEqual(new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000))
    expect(keep).toEqual(
      expect.arrayContaining([
        ActivityActions.PAYMENT_DELETE,
        ActivityActions.WORK_DELETE,
        ActivityActions.APPOINTMENT_DELETE,
        ActivityActions.VISIT_DELETE,
        ActivityActions.DOCTOR_UPDATE,
        ActivityActions.PATIENT_UPDATE,
        ActivityActions.WORK_CATEGORY_UPDATE,
      ]),
    )
    expect(keep).not.toContain(ActivityActions.AUTH_LOGIN)
    expect(keep).not.toContain(ActivityActions.BACKUP_CREATE)
    expect(keep).not.toContain(ActivityActions.SYSTEM_MAINTENANCE)
  })

  it('never throws when the store fails', async () => {
    const create = vi.fn().mockRejectedValue(new Error('db down'))
    const service = createActivityLogsService(fakeRepository({ create }).repository)

    await expect(service.record({ action: ActivityActions.AUTH_LOGOUT })).resolves.toBeUndefined()
    expect(create).toHaveBeenCalledOnce()
  })
})

describe('activity logs service (read side)', () => {
  it('maps stats over the last 24 hours', async () => {
    const countStats = vi.fn(fakeRepository().repository.countStats)
    const now = new Date('2026-12-22T12:00:00.000Z')
    const service = createActivityLogsService(fakeRepository({ countStats }).repository, () => now)

    await expect(service.stats()).resolves.toEqual({
      total: 9,
      last24h: 4,
      failed24h: 1,
      activeUsers24h: 2,
      actions: ['a'],
    })
    expect(countStats).toHaveBeenCalledWith(new Date('2026-12-21T12:00:00.000Z'))
  })

  it('throws ACTIVITY_LOG_NOT_FOUND for an unknown id', async () => {
    const service = createActivityLogsService(fakeRepository().repository)
    await expect(service.getById('nope')).rejects.toMatchObject({
      status: 404,
      code: 'ACTIVITY_LOG_NOT_FOUND',
    } satisfies Partial<AppError>)
  })
})
