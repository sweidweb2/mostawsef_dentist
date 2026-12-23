import { mkdtemp, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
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

/** Collects a binary response body (supertest only buffers text types by default). */
function binary(res: unknown, done: (err: Error | null, body: Buffer) => void) {
  const stream = res as NodeJS.ReadableStream
  const chunks: Buffer[] = []
  stream.on('data', (chunk: Buffer) => chunks.push(chunk))
  stream.on('end', () => done(null, Buffer.concat(chunks)))
}

describe.skipIf(!hasDb)('backups (integration)', () => {
  let dir: string
  let app: ReturnType<typeof createApp>

  beforeAll(async () => {
    await migrateTestDatabase()
    dir = await mkdtemp(path.join(os.tmpdir(), 'backups-it-'))
    app = createApp({
      config: loadTestConfig({ DATABASE_URL: process.env.DATABASE_URL, BACKUP_DIR: dir }),
    })
  }, 60_000)

  beforeEach(async () => {
    await getPrisma().backup.deleteMany()
    await clearUsers()
  })

  afterAll(async () => {
    await getPrisma().backup.deleteMany()
    await clearUsers()
    await disconnectPrisma()
    await rm(dir, { recursive: true, force: true })
  })

  async function tokenFor(role: 'SUPER' | 'USER') {
    const email = `${role.toLowerCase()}-backups@example.com`
    await getPrisma().user.create({
      data: { email, passwordHash: await hashPassword('password1'), role, status: 'ACTIVE' },
    })
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: 'password1' })
    expect(res.status).toBe(200)
    return res.body.tokens.accessToken as string
  }

  it('is SUPER only', async () => {
    expect((await request(app).get('/api/v1/backups')).status).toBe(401)
    expect((await request(app).post('/api/v1/backups').send({ format: 'SQL' })).status).toBe(401)

    const token = await tokenFor('USER')
    const res = await request(app)
      .post('/api/v1/backups')
      .set('Authorization', `Bearer ${token}`)
      .send({ format: 'SQL' })
    expect(res.status).toBe(403)
    expect(await readdir(dir)).toEqual([])
  })

  it('validates the format', async () => {
    const token = await tokenFor('SUPER')
    const res = await request(app)
      .post('/api/v1/backups')
      .set('Authorization', `Bearer ${token}`)
      .send({ format: 'ZIP' })
    expect(res.status).toBe(400)
  })

  it('creates, lists, downloads, reruns and deletes a backup', async () => {
    const since = new Date()
    const token = await tokenFor('SUPER')
    const auth = { Authorization: `Bearer ${token}` }

    const created = await request(app).post('/api/v1/backups').set(auth).send({ format: 'DUMP' })
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ status: 'SUCCEEDED', format: 'DUMP', fileAvailable: true })
    expect(created.body.tableCount).toBeGreaterThan(5)

    const list = await request(app).get('/api/v1/backups').set(auth)
    expect(list.body.meta.total).toBe(1)
    expect(list.body.data[0].createdBy.email).toBe('super-backups@example.com')

    const download = await request(app)
      .get(`/api/v1/backups/${created.body.id}/download`)
      .set(auth)
      .buffer(true)
      .parse(binary)
    expect(download.status).toBe(200)
    expect(download.headers['content-disposition']).toContain(created.body.fileName)
    const script = gunzipSync(download.body as Buffer).toString('utf8')
    expect(script).toContain('TRUNCATE TABLE')
    expect(script).toContain('INSERT INTO "users"')

    const rerun = await request(app).post(`/api/v1/backups/${created.body.id}/rerun`).set(auth)
    expect(rerun.status).toBe(201)
    expect(rerun.body.format).toBe('DUMP')
    expect(rerun.body.id).not.toBe(created.body.id)

    const stats = await request(app).get('/api/v1/backups/stats').set(auth)
    expect(stats.body).toMatchObject({ total: 2, succeeded: 2, failed: 0 })

    expect((await request(app).delete(`/api/v1/backups/${created.body.id}`).set(auth)).status).toBe(
      204,
    )
    expect(await readdir(dir)).toEqual([rerun.body.fileName])

    const actions = await getPrisma().activityLog.findMany({
      where: { action: { startsWith: 'backup.' }, createdAt: { gte: since } },
      select: { action: true },
    })
    expect(actions.map((a) => a.action).sort()).toEqual([
      'backup.create',
      'backup.create',
      'backup.delete',
      'backup.download',
    ])
  })
})
