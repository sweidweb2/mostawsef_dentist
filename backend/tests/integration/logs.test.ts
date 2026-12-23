import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createApp } from '../../src/app.js'
import { getPrisma } from '../../src/database/prisma.js'
import { hashPassword } from '../../src/modules/auth/auth.tokens.js'
import { reportError } from '../../src/modules/error-logs/index.js'
import { loadTestConfig } from '../helpers/test-config.js'
import {
  canConnectToDatabase,
  clearUsers,
  disconnectPrisma,
  migrateTestDatabase,
} from '../helpers/test-db.js'

const hasDb = await canConnectToDatabase()

describe.skipIf(!hasDb)('logging engines (integration)', () => {
  const config = loadTestConfig({
    DATABASE_URL: process.env.DATABASE_URL,
  })
  let app: ReturnType<typeof createApp>

  beforeAll(async () => {
    await migrateTestDatabase()
    app = createApp({ config })
  }, 60_000)

  beforeEach(async () => {
    await clearUsers()
  })

  afterAll(async () => {
    await clearUsers()
    await disconnectPrisma()
  })

  async function createUser(role: 'SUPER' | 'USER', email: string) {
    return getPrisma().user.create({
      data: {
        email,
        passwordHash: await hashPassword('password1'),
        role,
        status: 'ACTIVE',
        profile: {
          create: { firstName: role, lastName: 'Test', displayName: `${role} Test` },
        },
      },
    })
  }

  async function login(email: string) {
    const res = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'password1',
    })
    expect(res.status).toBe(200)
    return res.body.tokens.accessToken as string
  }

  async function superToken() {
    await createUser('SUPER', 'super-logs@example.com')
    return login('super-logs@example.com')
  }

  describe('access', () => {
    it.each(['/api/v1/activity-logs', '/api/v1/error-logs', '/api/v1/error-logs/stats'])(
      'requires auth for %s',
      async (path) => {
        expect((await request(app).get(path)).status).toBe(401)
      },
    )

    it('forbids non-SUPER roles', async () => {
      await createUser('USER', 'user-logs@example.com')
      const token = await login('user-logs@example.com')
      for (const path of ['/api/v1/activity-logs', '/api/v1/error-logs']) {
        const res = await request(app).get(path).set('Authorization', `Bearer ${token}`)
        expect(res.status).toBe(403)
      }
    })
  })

  describe('activity logs', () => {
    it('records successful and failed logins with request info', async () => {
      const token = await superToken()
      await request(app)
        .post('/api/v1/auth/login')
        .set('User-Agent', 'vitest-agent')
        .send({ email: 'super-logs@example.com', password: 'wrong-password' })

      const res = await request(app)
        .get('/api/v1/activity-logs')
        .query({ action: 'auth.login', outcome: 'FAILURE' })
        .set('Authorization', `Bearer ${token}`)

      expect(res.status).toBe(200)
      expect(res.body.meta).toMatchObject({ page: 1, limit: 20, total: 1 })
      expect(res.body.data[0]).toMatchObject({
        action: 'auth.login',
        outcome: 'FAILURE',
        user: { email: 'super-logs@example.com' },
      })
      expect(res.body.data[0].requestId).toEqual(expect.any(String))
      // List rows stay light; the detail carries the context and the device.
      expect(res.body.data[0]).not.toHaveProperty('meta')
      expect(res.body.data[0]).not.toHaveProperty('userAgent')
      const detail = await request(app)
        .get(`/api/v1/activity-logs/${res.body.data[0].id}`)
        .set('Authorization', `Bearer ${token}`)
      expect(detail.body).toMatchObject({
        meta: { reason: 'wrong-password' },
        userAgent: 'vitest-agent',
      })
    })

    it('paginates, searches, and serves stats + details', async () => {
      const token = await superToken()
      const auth = { Authorization: `Bearer ${token}` }

      const page = await request(app)
        .get('/api/v1/activity-logs')
        .query({ page: 1, limit: 1, q: 'SUPER-LOGS@' })
        .set(auth)
      expect(page.status).toBe(200)
      expect(page.body.data).toHaveLength(1)

      const stats = await request(app).get('/api/v1/activity-logs/stats').set(auth)
      expect(stats.status).toBe(200)
      expect(stats.body).toMatchObject({ total: 1, last24h: 1, failed24h: 0, activeUsers24h: 1 })
      expect(stats.body.actions).toContain('auth.login')

      const detail = await request(app)
        .get(`/api/v1/activity-logs/${page.body.data[0].id}`)
        .set(auth)
      expect(detail.status).toBe(200)
      expect(detail.body.id).toBe(page.body.data[0].id)

      const missing = await request(app).get('/api/v1/activity-logs/missing-id').set(auth)
      expect(missing.status).toBe(404)
    })

    it('rejects an inverted date range', async () => {
      const token = await superToken()
      const res = await request(app)
        .get('/api/v1/activity-logs')
        .query({ from: '2026-12-22T00:00:00Z', to: '2026-12-01T00:00:00Z' })
        .set('Authorization', `Bearer ${token}`)
      expect(res.status).toBe(400)
    })
  })

  describe('system errors', () => {
    it('stores engine reports, filters them, and resolves / reopens them', async () => {
      const token = await superToken()
      const auth = { Authorization: `Bearer ${token}` }
      await reportError(new Error('boom'), { source: 'JOB', meta: { job: 'test' } })

      const list = await request(app).get('/api/v1/error-logs').query({ source: 'JOB' }).set(auth)
      expect(list.status).toBe(200)
      expect(list.body.data).toHaveLength(1)
      const error = list.body.data[0]
      expect(error).toMatchObject({
        source: 'JOB',
        severity: 'ERROR',
        message: 'boom',
        resolvedAt: null,
      })
      // List rows stay light; the detail carries the stack and the context.
      expect(error).not.toHaveProperty('stack')
      expect(error).not.toHaveProperty('meta')
      const detail = await request(app).get(`/api/v1/error-logs/${error.id}`).set(auth)
      expect(detail.body).toMatchObject({ meta: { job: 'test' }, stack: expect.any(String) })

      const resolved = await request(app)
        .patch(`/api/v1/error-logs/${error.id}`)
        .set(auth)
        .send({ resolved: true })
      expect(resolved.status).toBe(200)
      expect(resolved.body.resolvedBy).toMatchObject({ email: 'super-logs@example.com' })

      const open = await request(app).get('/api/v1/error-logs').query({ state: 'open' }).set(auth)
      expect(open.body.meta.total).toBe(0)

      const stats = await request(app).get('/api/v1/error-logs/stats').set(auth)
      expect(stats.body).toEqual({ total: 1, open: 0, openCritical: 0, last24h: 1 })

      const audit = await request(app)
        .get('/api/v1/activity-logs')
        .query({ action: 'error-log.resolve' })
        .set(auth)
      expect(audit.body.data[0]).toMatchObject({ entity: 'error-log', entityId: error.id })

      const reopened = await request(app)
        .patch(`/api/v1/error-logs/${error.id}`)
        .set(auth)
        .send({ resolved: false })
      expect(reopened.body).toMatchObject({ resolvedAt: null, resolvedBy: null })
    })

    it('accepts client crash reports without auth and validates them', async () => {
      const ok = await request(app).post('/api/v1/error-logs/client').send({
        kind: 'render',
        name: 'TypeError',
        message: 'x is undefined',
        route: '/clinic/appointments?q=1',
      })
      expect(ok.status).toBe(204)

      const bad = await request(app)
        .post('/api/v1/error-logs/client')
        .send({ kind: 'render', message: '', extra: true })
      expect(bad.status).toBe(400)

      const row = await getPrisma().errorLog.findFirst({ where: { source: 'CLIENT' } })
      expect(row).toMatchObject({ code: 'CLIENT_RENDER', path: '/clinic/appointments' })
    })
  })
})
