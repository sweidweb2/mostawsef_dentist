import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createApp } from '../../src/app.js'
import { getPrisma } from '../../src/database/prisma.js'
import { hashPassword } from '../../src/modules/auth/auth.tokens.js'
import { loadTestConfig } from '../helpers/test-config.js'
import {
  canConnectToDatabase,
  clearUsers,
  disconnectPrisma,
  migrateTestDatabase,
} from '../helpers/test-db.js'

const hasDb = await canConnectToDatabase()

/**
 * `/users` is still a placeholder (its service answers 501 for writes and its repository has no
 * data yet), but its access rules are real: sign-in required, and admin-only actions stay
 * admin-only. These tests pin the access rules, not the placeholder answers.
 */
describe.skipIf(!hasDb)('users API access (integration)', () => {
  const config = loadTestConfig({ DATABASE_URL: process.env.DATABASE_URL })
  const app = createApp({ config })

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

  async function tokenFor(role: 'SUPER' | 'USER') {
    const email = `${role.toLowerCase()}-users@example.com`
    await getPrisma().user.create({
      data: { email, passwordHash: await hashPassword('password1'), role, status: 'ACTIVE' },
    })
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: 'password1' })
    expect(res.status).toBe(200)
    return { Authorization: `Bearer ${res.body.tokens.accessToken as string}` }
  }

  it('needs a sign-in for every route', async () => {
    expect((await request(app).get('/api/v1/users')).status).toBe(401)
    expect((await request(app).get('/api/v1/users/u1')).status).toBe(401)
    expect((await request(app).post('/api/v1/users').send({})).status).toBe(401)
    expect((await request(app).patch('/api/v1/users/u1').send({ name: 'x' })).status).toBe(401)
    expect((await request(app).post('/api/v1/users/u1/deactivate')).status).toBe(401)
    const forged = { Authorization: 'Bearer not-a-token' }
    expect((await request(app).get('/api/v1/users').set(forged)).status).toBe(401)
  })

  it('keeps listing, creating and deactivating users for admins', async () => {
    const user = await tokenFor('USER')
    expect((await request(app).get('/api/v1/users').set(user)).status).toBe(403)
    expect(
      (
        await request(app)
          .post('/api/v1/users')
          .set(user)
          .send({ email: 'new@example.com', name: 'New' })
      ).status,
    ).toBe(403)
    expect((await request(app).post('/api/v1/users/u1/deactivate').set(user)).status).toBe(403)

    const admin = await tokenFor('SUPER')
    const list = await request(app).get('/api/v1/users').set(admin)
    expect(list.status).toBe(200)
    expect(Array.isArray(list.body.data)).toBe(true)
  })

  it('validates input before anything else (admin)', async () => {
    const admin = await tokenFor('SUPER')
    const bad = await request(app).post('/api/v1/users').set(admin).send({ email: 'not-an-email' })
    expect(bad.status).toBe(400)
    expect((await request(app).patch('/api/v1/users/u1').set(admin).send({})).status).toBe(400)
  })
})
