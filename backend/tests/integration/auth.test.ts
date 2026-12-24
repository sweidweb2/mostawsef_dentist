import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createApp } from '../../src/app.js'
import { loadTestConfig } from '../helpers/test-config.js'
import {
  canConnectToDatabase,
  clearUsers,
  disconnectPrisma,
  migrateTestDatabase,
} from '../helpers/test-db.js'

const hasDb = await canConnectToDatabase()

describe.skipIf(!hasDb)('auth API (integration)', () => {
  const config = loadTestConfig({
    DATABASE_URL: process.env.DATABASE_URL,
  })

  beforeAll(async () => {
    await migrateTestDatabase()
  }, 60_000)

  beforeEach(async () => {
    await clearUsers()
  })

  afterAll(async () => {
    await clearUsers()
    await disconnectPrisma()
  })

  /** `refresh_token=<value>` from a response's Set-Cookie, ready to send back. */
  function refreshCookieOf(res: request.Response): string {
    const header = res.headers['set-cookie'] as unknown as string[] | undefined
    const cookie = header?.find((c) => c.startsWith('refresh_token='))
    expect(cookie).toBeTruthy()
    return cookie!.split(';')[0]!
  }

  /** A cookie-authenticated auth call, as the web client sends it (CSRF header included). */
  function authCall(app: ReturnType<typeof createApp>, path: string, cookie?: string) {
    const req = request(app).post(`/api/v1/auth/${path}`).set('X-Requested-With', 'fetch')
    return cookie ? req.set('Cookie', cookie) : req
  }

  it('registers, logs in, refreshes, and logs out', async () => {
    const app = createApp({ config })

    const register = await request(app).post('/api/v1/auth/register').send({
      email: 'Ada@Example.com',
      password: 'password1',
      firstName: 'Ada',
      lastName: 'Lovelace',
    })

    expect(register.status).toBe(201)
    expect(register.body.user).toMatchObject({
      email: 'ada@example.com',
      role: 'USER',
      profile: {
        firstName: 'Ada',
        lastName: 'Lovelace',
        displayName: 'Ada Lovelace',
      },
    })
    expect(register.body.tokens.accessToken).toBeTruthy()
    // The refresh token never appears in a body — only in the httpOnly cookie.
    expect(register.body.tokens.refreshToken).toBeUndefined()
    refreshCookieOf(register)

    const login = await request(app).post('/api/v1/auth/login').send({
      email: 'ada@example.com',
      password: 'password1',
    })
    expect(login.status).toBe(200)
    expect(login.body.user.id).toBe(register.body.user.id)
    const setCookie = (login.headers['set-cookie'] as unknown as string[]).join(';')
    expect(setCookie).toMatch(/HttpOnly/i)
    expect(setCookie).toMatch(/SameSite=Strict/i)
    expect(setCookie).toMatch(/Path=\/api\/v1\/auth/i)

    const refresh = await authCall(app, 'refresh', refreshCookieOf(login))
    expect(refresh.status).toBe(200)
    expect(refresh.body.accessToken).toBeTruthy()
    expect(refresh.body.refreshToken).toBeUndefined()

    const logout = await authCall(app, 'logout', refreshCookieOf(refresh))
    expect(logout.status).toBe(204)
    // The cookie is cleared (expired) on sign-out.
    expect((logout.headers['set-cookie'] as unknown as string[]).join(';')).toMatch(
      /refresh_token=;/,
    )
  })

  it('returns 409 when email is already registered', async () => {
    const app = createApp({ config })

    await request(app).post('/api/v1/auth/register').send({
      email: 'dup@example.com',
      password: 'password1',
    })

    const res = await request(app).post('/api/v1/auth/register').send({
      email: 'dup@example.com',
      password: 'password1',
    })

    expect(res.status).toBe(409)
    expect(res.body.code).toBe('CONFLICT')
  })

  it('returns 401 for bad login credentials', async () => {
    const app = createApp({ config })

    await request(app).post('/api/v1/auth/register').send({
      email: 'login@example.com',
      password: 'password1',
    })

    const res = await request(app).post('/api/v1/auth/login').send({
      email: 'login@example.com',
      password: 'wrong-password',
    })

    expect(res.status).toBe(401)
    expect(res.body.code).toBe('UNAUTHORIZED')
  })

  it('returns 401 for an invalid or missing refresh cookie', async () => {
    const app = createApp({ config })
    const invalid = await authCall(app, 'refresh', 'refresh_token=not-a-valid-token')
    expect(invalid.status).toBe(401)
    expect(invalid.body.code).toBe('UNAUTHORIZED')

    const missing = await authCall(app, 'refresh')
    expect(missing.status).toBe(401)
  })

  it('answers a malformed refresh cookie with 401 / 204, never a 500', async () => {
    const app = createApp({ config })
    const malformed = 'refresh_token=%E0%A4%A' // invalid %-escape: decodeURIComponent throws

    const refresh = await authCall(app, 'refresh', malformed)
    expect(refresh.status).toBe(401)
    expect(refresh.body.code).toBe('UNAUTHORIZED')

    const logout = await authCall(app, 'logout', malformed)
    expect(logout.status).toBe(204)
  })

  async function registerAndLogin(app: ReturnType<typeof createApp>, email: string) {
    await request(app).post('/api/v1/auth/register').send({ email, password: 'password1' })
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: 'password1' })
    expect(login.status).toBe(200)
    return refreshCookieOf(login)
  }

  it('refuses refresh and logout without the CSRF header', async () => {
    const app = createApp({ config })
    const cookie = await registerAndLogin(app, 'csrf@example.com')

    const refresh = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie)
    expect(refresh.status).toBe(403)

    const logout = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie)
    expect(logout.status).toBe(403)

    // The session is untouched: the real client can still refresh.
    expect((await authCall(app, 'refresh', cookie)).status).toBe(200)
  })

  it('ignores a refresh token sent in the body', async () => {
    const app = createApp({ config })
    const cookie = await registerAndLogin(app, 'body@example.com')
    const token = cookie.slice('refresh_token='.length)

    const res = await authCall(app, 'refresh').send({ refreshToken: token })
    expect(res.status).toBe(401)
  })

  it('rotates refresh tokens: a used token cannot be replayed', async () => {
    const app = createApp({ config })
    const first = await registerAndLogin(app, 'rotate@example.com')

    const rotated = await authCall(app, 'refresh', first)
    expect(rotated.status).toBe(200)
    const second = refreshCookieOf(rotated)
    expect(second).not.toBe(first)

    const replay = await authCall(app, 'refresh', first)
    expect(replay.status).toBe(401)

    // Reuse revoked the whole family — the newest token is dead too.
    const afterReuse = await authCall(app, 'refresh', second)
    expect(afterReuse.status).toBe(401)
  })

  it('logout revokes the refresh token server-side', async () => {
    const app = createApp({ config })
    const cookie = await registerAndLogin(app, 'logout@example.com')

    const logout = await authCall(app, 'logout', cookie)
    expect(logout.status).toBe(204)

    const refresh = await authCall(app, 'refresh', cookie)
    expect(refresh.status).toBe(401)
  })

  describe('with public registration closed (default)', () => {
    const closedConfig = loadTestConfig({
      DATABASE_URL: process.env.DATABASE_URL,
      ALLOW_PUBLIC_REGISTRATION: 'false',
    })

    it('first registration creates the SUPER owner; later ones are refused', async () => {
      const app = createApp({ config: closedConfig })

      const owner = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: 'owner@example.com', password: 'password1' })
      expect(owner.status).toBe(201)
      expect(owner.body.user.role).toBe('SUPER')

      const second = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: 'intruder@example.com', password: 'password1' })
      expect(second.status).toBe(403)
      expect(second.body.code).toBe('REGISTRATION_CLOSED')
    })

    it('concurrent first-run registrations create exactly one account', async () => {
      const app = createApp({ config: closedConfig })

      const results = await Promise.all(
        ['a', 'b', 'c'].map((name) =>
          request(app)
            .post('/api/v1/auth/register')
            .send({ email: `${name}@example.com`, password: 'password1' }),
        ),
      )

      expect(results.filter((res) => res.status === 201)).toHaveLength(1)
      expect(results.filter((res) => res.status === 403)).toHaveLength(2)
    })
  })

  it('first-run setup, change password and recovery with the one-time code', async () => {
    const app = createApp({ config })
    const owner = 'asweid657@gmail.com'

    expect((await request(app).get('/api/v1/auth/setup')).body).toEqual({
      needsSetup: true,
      email: owner,
    })

    const setup = await request(app).post('/api/v1/auth/setup').send({ password: 'first-pass' })
    expect(setup.status).toBe(201)
    expect(setup.body.user).toMatchObject({ email: owner, role: 'SUPER' })
    const firstCode = setup.body.recoveryCode as string
    expect(firstCode).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/)
    refreshCookieOf(setup)

    // Setup works once.
    expect((await request(app).get('/api/v1/auth/setup')).body.needsSetup).toBe(false)
    const again = await request(app).post('/api/v1/auth/setup').send({ password: 'other-pass' })
    expect(again.status).toBe(409)

    // Change password: needs a session and the right current password.
    const bearer = `Bearer ${setup.body.tokens.accessToken as string}`
    expect(
      (
        await request(app)
          .post('/api/v1/auth/change-password')
          .send({ currentPassword: 'first-pass', newPassword: 'second-pass' })
      ).status,
    ).toBe(401)
    const wrong = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', bearer)
      .send({ currentPassword: 'nope', newPassword: 'second-pass' })
    expect(wrong.status).toBe(403)
    const changed = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', bearer)
      .send({ currentPassword: 'first-pass', newPassword: 'second-pass' })
    expect(changed.status).toBe(200)
    // The session from before the change can no longer be renewed.
    expect((await authCall(app, 'refresh', refreshCookieOf(setup))).status).toBe(401)

    // Recovery: the code (typed loosely) sets a new password once.
    const recover = await request(app)
      .post('/api/v1/auth/recover')
      .send({
        email: owner,
        recoveryCode: firstCode.toLowerCase().replaceAll('-', ' '),
        newPassword: 'third-pass',
      })
    expect(recover.status).toBe(200)
    expect(recover.body.recoveryCode).not.toBe(firstCode)
    const reuse = await request(app)
      .post('/api/v1/auth/recover')
      .send({ email: owner, recoveryCode: firstCode, newPassword: 'fourth-pass' })
    expect(reuse.status).toBe(401)

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: owner, password: 'third-pass' })
    expect(login.status).toBe(200)
  })
})
