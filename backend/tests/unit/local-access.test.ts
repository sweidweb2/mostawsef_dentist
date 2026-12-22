import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'

import { createLocalAccessGuard, LOCAL_ACCESS_COOKIE } from '../../src/middleware/local-access.js'

const TOKEN = 'a'.repeat(64)

function guardedApp(token: string | undefined) {
  const app = express()
  app.use(createLocalAccessGuard(token))
  app.get('/api/v1/health', (_req, res) => res.json({ ok: true }))
  app.get('/api/v1/health/db', (_req, res) => res.json({ ok: true }))
  app.get('/api/v1/patients', (_req, res) => res.json({ data: [] }))
  app.get('/api/v1/healthy-looking', (_req, res) => res.json({ data: [] }))
  app.get('/', (_req, res) => res.send('<html></html>'))
  return app
}

describe('local access guard', () => {
  it('is a no-op without a token (web / dev flow)', async () => {
    const res = await request(guardedApp(undefined)).get('/api/v1/patients')
    expect(res.status).toBe(200)
  })

  it('rejects API calls without the cookie', async () => {
    const res = await request(guardedApp(TOKEN)).get('/api/v1/patients')
    expect(res.status).toBe(403)
    expect(res.body.code).toBe('FORBIDDEN')
  })

  it('rejects a wrong cookie value, including a different length', async () => {
    const app = guardedApp(TOKEN)
    for (const value of ['b'.repeat(64), 'short']) {
      const res = await request(app)
        .get('/api/v1/patients')
        .set('Cookie', `${LOCAL_ACCESS_COOKIE}=${value}`)
      expect(res.status).toBe(403)
    }
  })

  it('accepts the right cookie among others', async () => {
    const res = await request(guardedApp(TOKEN))
      .get('/api/v1/patients')
      .set('Cookie', `theme=dark; ${LOCAL_ACCESS_COOKIE}=${TOKEN}; x=1`)
    expect(res.status).toBe(200)
  })

  it('keeps health probes and the SPA open, but not look-alike API paths', async () => {
    const app = guardedApp(TOKEN)
    expect((await request(app).get('/api/v1/health')).status).toBe(200)
    expect((await request(app).get('/api/v1/health/db')).status).toBe(200)
    expect((await request(app).get('/')).status).toBe(200)
    expect((await request(app).get('/api/v1/healthy-looking')).status).toBe(403)
  })
})
