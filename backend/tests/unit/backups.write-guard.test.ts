import type { NextFunction, Request, Response } from 'express'
import { describe, expect, it, vi } from 'vitest'

import type { BackupsService } from '../../src/modules/backups/backups.service.js'
import { createRestoreWriteGuard } from '../../src/modules/backups/index.js'

function run(restoring: boolean, method: string, path: string) {
  const guard = createRestoreWriteGuard({ isRestoring: () => restoring } as BackupsService)
  const next = vi.fn((_error?: unknown) => {})
  guard({ method, path } as Request, {} as Response, next as unknown as NextFunction)
  return next.mock.calls[0]?.[0] as { status?: number; code?: string } | undefined
}

describe('writes during a restore', () => {
  it('refuses clinic writes while a restore runs, with a clear 409', () => {
    expect(run(true, 'POST', '/appointments')).toMatchObject({
      status: 409,
      code: 'RESTORE_IN_PROGRESS',
    })
    expect(run(true, 'PATCH', '/works/w1')).toMatchObject({ code: 'RESTORE_IN_PROGRESS' })
    expect(run(true, 'DELETE', '/doctors/d1')).toMatchObject({ code: 'RESTORE_IN_PROGRESS' })
  })

  it('lets reads, sign-in, the backups area and crash reports through', () => {
    expect(run(true, 'GET', '/patients')).toBeUndefined()
    expect(run(true, 'POST', '/auth/refresh')).toBeUndefined()
    expect(run(true, 'POST', '/backups/b1/restore')).toBeUndefined()
    expect(run(true, 'PUT', '/backup-settings')).toBeUndefined()
    expect(run(true, 'POST', '/error-logs/client')).toBeUndefined()
  })

  it('does nothing when no restore runs', () => {
    expect(run(false, 'POST', '/appointments')).toBeUndefined()
  })
})
