import express from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const reportError = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../src/modules/error-logs/index.js', () => ({ reportError }))

import { errorHandler } from '../../src/errors/error.middleware.js'

/** An error shaped like Prisma's known-request error. */
function prismaError(code: string) {
  return Object.assign(new Error(`prisma ${code}`), { name: 'PrismaClientKnownRequestError', code })
}

function appThrowing(error: unknown) {
  const app = express()
  app.get('/boom', () => {
    throw error
  })
  app.use(errorHandler)
  return app
}

describe('errorHandler: database errors from parallel changes', () => {
  beforeEach(() => reportError.mockClear())

  it.each([
    ['a referenced row removed meanwhile (P2003)', 'P2003'],
    ['a lost serializable race (P2034)', 'P2034'],
  ])('answers 409 CONFLICT for %s, without storing a system error', async (_label, code) => {
    const res = await request(appThrowing(prismaError(code))).get('/boom')

    expect(res.status).toBe(409)
    expect(res.body.code).toBe('CONFLICT')
    expect(reportError).not.toHaveBeenCalled()
  })

  it('keeps any other database error a reported 500', async () => {
    const res = await request(appThrowing(prismaError('P2002'))).get('/boom')

    expect(res.status).toBe(500)
    expect(res.body.code).toBe('INTERNAL_ERROR')
    expect(reportError).toHaveBeenCalledOnce()
  })
})
