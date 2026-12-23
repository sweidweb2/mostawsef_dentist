import request from 'supertest'
import { describe, expect, it } from 'vitest'

import { createApp } from '../../src/app.js'
import { loadConfig } from '../../src/config/index.js'

describe('Security middleware', () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: '3000',
    CORS_ORIGINS: 'http://localhost:5173',
    TRUST_PROXY: 'false',
    JSON_BODY_LIMIT: '1kb',
  })
  const app = createApp({ config })

  it('sets Helmet security headers', async () => {
    const res = await request(app).get('/api/v1/health')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-dns-prefetch-control']).toBe('off')
  })

  it('rejects oversized JSON bodies', async () => {
    const big = 'x'.repeat(2048)
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send({ email: 'a@b.co', password: big })

    expect(res.status).toBe(413)
  })

  it('answers malformed JSON with 400, not 500', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": ')

    expect(res.status).toBe(400)
    expect(res.body).toEqual({ code: 'VALIDATION_ERROR', message: 'Malformed JSON body' })
  })

  it('replaces a malformed x-request-id with a generated one', async () => {
    const evil = 'x'.repeat(500)
    const res = await request(app).get('/api/v1/health').set('x-request-id', evil)
    expect(res.headers['x-request-id']).not.toBe(evil)
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('keeps a well-formed x-request-id', async () => {
    const res = await request(app).get('/api/v1/health').set('x-request-id', 'abc-123')
    expect(res.headers['x-request-id']).toBe('abc-123')
  })

  describe('Host allowlist (desktop DNS-rebinding guard)', () => {
    const desktop = createApp({
      config: loadConfig({
        NODE_ENV: 'test',
        CORS_ORIGINS: 'http://127.0.0.1:47831',
        ALLOWED_HOSTS: '127.0.0.1:47831,localhost:47831',
      }),
    })

    it('accepts the app own host', async () => {
      const res = await request(desktop).get('/api/v1/health').set('Host', '127.0.0.1:47831')
      expect(res.status).toBe(200)
    })

    it('rejects any other host (e.g. a rebound attacker domain)', async () => {
      const res = await request(desktop).get('/api/v1/health').set('Host', 'evil.example:47831')
      expect(res.status).toBe(403)
      expect(res.body.code).toBe('FORBIDDEN')
    })
  })
})

describe('production config', () => {
  const base = {
    NODE_ENV: 'production',
    CORS_ORIGINS: 'https://clinic.example',
    LOCAL_ACCESS_TOKEN: 't'.repeat(48),
  }
  const strongA = 'a'.repeat(64)
  const strongB = 'b'.repeat(64)

  it('accepts long, distinct secrets', () => {
    expect(() =>
      loadConfig({ ...base, JWT_ACCESS_SECRET: strongA, JWT_REFRESH_SECRET: strongB }),
    ).not.toThrow()
  })

  it('rejects missing secrets', () => {
    expect(() => loadConfig(base)).toThrow(/JWT_ACCESS_SECRET/)
  })

  it('rejects short secrets', () => {
    expect(() =>
      loadConfig({ ...base, JWT_ACCESS_SECRET: 'short', JWT_REFRESH_SECRET: strongB }),
    ).toThrow(/at least 32/)
  })

  it('rejects the .env.example placeholders', () => {
    expect(() =>
      loadConfig({
        ...base,
        JWT_ACCESS_SECRET: `change_me_access_secret_${'x'.repeat(20)}`,
        JWT_REFRESH_SECRET: strongB,
      }),
    ).toThrow(/placeholder/)
  })

  it('rejects identical access and refresh secrets', () => {
    expect(() =>
      loadConfig({ ...base, JWT_ACCESS_SECRET: strongA, JWT_REFRESH_SECRET: strongA }),
    ).toThrow(/different/)
  })

  describe('clinic routes (no sign-in) must not be left open', () => {
    const secrets = { JWT_ACCESS_SECRET: strongA, JWT_REFRESH_SECRET: strongB }
    const { LOCAL_ACCESS_TOKEN: _token, ...withoutToken } = base

    it('refuses to start without LOCAL_ACCESS_TOKEN', () => {
      expect(() => loadConfig({ ...withoutToken, ...secrets })).toThrow(/LOCAL_ACCESS_TOKEN/)
      expect(() => loadConfig({ ...withoutToken, ...secrets, NODE_ENV: 'staging' })).toThrow(
        /LOCAL_ACCESS_TOKEN/,
      )
    })

    it('starts with LOCAL_ACCESS_TOKEN (the desktop app)', () => {
      expect(() => loadConfig({ ...base, ...secrets })).not.toThrow()
    })

    it('starts without it only on explicit ALLOW_PUBLIC_CLINIC=true', () => {
      const config = loadConfig({ ...withoutToken, ...secrets, ALLOW_PUBLIC_CLINIC: 'true' })
      expect(config.allowPublicClinic).toBe(true)
    })

    it('never blocks development or tests', () => {
      expect(() => loadConfig({ NODE_ENV: 'development' })).not.toThrow()
      expect(() => loadConfig({ NODE_ENV: 'test' })).not.toThrow()
    })
  })
})
