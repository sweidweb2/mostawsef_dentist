import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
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
const INTERNAL_TOKEN = 'internal-token-for-tests-0123456789abcdef'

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
      config: loadTestConfig({
        DATABASE_URL: process.env.DATABASE_URL,
        BACKUP_DIR: dir,
        INTERNAL_TOKEN,
      }),
    })
  }, 60_000)

  beforeEach(async () => {
    await getPrisma().backup.deleteMany()
    await getPrisma().appSetting.deleteMany()
    await clearUsers()
  })

  afterAll(async () => {
    await getPrisma().backup.deleteMany()
    await getPrisma().appSetting.deleteMany()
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
    expect(script).toContain('\n-- patients\n')
    // What a restore never brings back stays out of the file (password hashes, sessions, logs).
    for (const table of ['users', 'profiles', 'refresh_tokens', 'activity_logs', 'backups']) {
      expect(script).not.toContain(`"${table}"`)
    }

    const rerun = await request(app).post(`/api/v1/backups/${created.body.id}/rerun`).set(auth)
    expect(rerun.status).toBe(201)
    expect(rerun.body.format).toBe('DUMP')
    expect(rerun.body.id).not.toBe(created.body.id)

    const stats = await request(app).get('/api/v1/backups/stats').set(auth)
    expect(stats.body).toMatchObject({ total: 2, succeeded: 2, failed: 0 })

    const removed = await request(app).delete(`/api/v1/backups/${created.body.id}`).set(auth)
    expect(removed.status).toBe(200)
    expect(removed.body).toEqual({ fileLeftIn: null })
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

  describe('automatic backups (desktop shell)', () => {
    it('needs the per-launch internal token', async () => {
      const auto = () => request(app).post('/api/v1/backups/auto').send({ trigger: 'ON_CLOSE' })
      expect((await auto()).status).toBe(401)
      expect((await auto().set('x-internal-token', 'x'.repeat(40))).status).toBe(401)

      const res = await auto().set('x-internal-token', INTERNAL_TOKEN)
      expect(res.status).toBe(200)
      expect(res.body).toMatchObject({ status: 'CREATED', backup: { trigger: 'ON_CLOSE' } })
    })

    it('does not exist where no internal token is configured (web server)', async () => {
      const web = createApp({
        config: loadTestConfig({ DATABASE_URL: process.env.DATABASE_URL, BACKUP_DIR: dir }),
      })
      const res = await request(web)
        .post('/api/v1/backups/auto')
        .set('x-internal-token', INTERNAL_TOKEN)
        .send({ trigger: 'ON_CLOSE' })
      expect(res.status).toBe(404)
    })

    it('skips a second close-backup when nothing changed in between', async () => {
      const auto = () =>
        request(app)
          .post('/api/v1/backups/auto')
          .set('x-internal-token', INTERNAL_TOKEN)
          .send({ trigger: 'ON_CLOSE' })
      expect((await auto()).body.status).toBe('CREATED')
      expect((await auto()).body).toEqual({ status: 'SKIPPED', reason: 'no-changes' })
    })
  })

  describe('backup settings (clinic Settings page)', () => {
    it('saves a chosen folder, and new backups go there', async () => {
      const folder = path.join(dir, 'chosen')
      const initial = await request(app).get('/api/v1/backup-settings')
      expect(initial.status).toBe(200)
      expect(initial.body).toMatchObject({ folder: null, autoEnabled: true, canEdit: true })

      const saved = await request(app).put('/api/v1/backup-settings').send({
        folder,
        fallbackFolder: null,
        autoEnabled: true,
        keepAutomatic: 10,
        autoFormat: 'JSON',
      })
      expect(saved.status).toBe(200)
      expect(saved.body).toMatchObject({ folder, folderState: 'OK', keepAutomatic: 10 })

      const token = await tokenFor('SUPER')
      const created = await request(app)
        .post('/api/v1/backups')
        .set('Authorization', `Bearer ${token}`)
        .send({ format: 'SQL' })
      expect(created.body).toMatchObject({ directory: folder, usedFallback: false })
      expect(await readdir(folder)).toEqual([created.body.fileName])
    })

    it('rejects relative folders and out-of-range values', async () => {
      const bad = await request(app).put('/api/v1/backup-settings').send({
        folder: 'backups',
        fallbackFolder: null,
        autoEnabled: true,
        keepAutomatic: 0,
        autoFormat: 'DUMP',
      })
      expect(bad.status).toBe(400)
    })
  })

  describe('restore', () => {
    it.each(['JSON', 'SQL', 'DUMP'] as const)(
      '%s: brings the clinic data back, keeps accounts, logs and backup history',
      async (format) => {
        const prisma = getPrisma()
        await mkdir(dir, { recursive: true })
        const token = await tokenFor('SUPER')
        const auth = { Authorization: `Bearer ${token}` }
        const kept = await prisma.doctor.create({ data: { name: `Dr. O'Kept ${format}` } })

        const backup = await request(app).post('/api/v1/backups').set(auth).send({ format })
        expect(backup.status).toBe(201)

        // After the backup: one doctor deleted, one added.
        await prisma.doctor.delete({ where: { id: kept.id } })
        const added = await prisma.doctor.create({ data: { name: 'Dr. Added later' } })
        const logsBefore = await prisma.activityLog.count()

        const restored = await request(app)
          .post(`/api/v1/backups/${backup.body.id}/restore`)
          .set(auth)
          .send({ confirm: true })
        expect(restored.status).toBe(200)
        expect(restored.body).toMatchObject({
          backupId: backup.body.id,
          safetyBackup: { trigger: 'BEFORE_RESTORE', status: 'SUCCEEDED' },
        })

        expect(await prisma.doctor.findUnique({ where: { id: kept.id } })).toMatchObject({
          name: `Dr. O'Kept ${format}`,
        })
        expect(await prisma.doctor.findUnique({ where: { id: added.id } })).toBeNull()
        // Kept as they are: the signed-in account, the audit log (plus the restore entry), the
        // backup history (the backup, its safety copy).
        expect((await request(app).get('/api/v1/backups').set(auth)).status).toBe(200)
        expect(await prisma.activityLog.count()).toBeGreaterThan(logsBefore)
        expect(await prisma.backup.count()).toBe(2)
      },
    )

    it('requires an explicit confirmation and SUPER', async () => {
      const token = await tokenFor('SUPER')
      const backup = await request(app)
        .post('/api/v1/backups')
        .set('Authorization', `Bearer ${token}`)
        .send({ format: 'SQL' })
      const url = `/api/v1/backups/${backup.body.id}/restore`

      expect((await request(app).post(url).send({ confirm: true })).status).toBe(401)
      const unconfirmed = await request(app)
        .post(url)
        .set('Authorization', `Bearer ${token}`)
        .send({})
      expect(unconfirmed.status).toBe(400)
    })
  })

  describe('reset data', () => {
    const URL = '/api/v1/backups/reset'

    it('keeps only the admin, backups and settings (and the price list when asked)', async () => {
      const prisma = getPrisma()
      await mkdir(dir, { recursive: true })
      const token = await tokenFor('SUPER')
      const auth = { Authorization: `Bearer ${token}` }
      const other = await prisma.user.create({
        data: { email: 'assistant-reset@example.com', passwordHash: 'x', role: 'USER' },
      })
      await prisma.doctor.create({ data: { name: 'Dr. Reset' } })
      const category = await prisma.workCategory.create({
        data: { name: 'Reset filling', price: 10 },
      })
      await prisma.appSetting.create({ data: { key: 'reset-test', value: { kept: true } } })

      const res = await request(app)
        .post(URL)
        .set(auth)
        .send({ password: 'password1', keepPriceList: true })

      expect(res.status).toBe(200)
      expect(res.body).toMatchObject({
        safetyBackup: { trigger: 'BEFORE_RESET', status: 'SUCCEEDED' },
        usersRemoved: 1,
      })
      expect(await prisma.doctor.count()).toBe(0)
      expect(await prisma.workCategory.findUnique({ where: { id: category.id } })).not.toBeNull()
      expect(await prisma.user.findUnique({ where: { id: other.id } })).toBeNull()
      expect(await prisma.user.count()).toBe(1)
      expect(await prisma.appSetting.count({ where: { key: 'reset-test' } })).toBe(1)
      expect(await prisma.backup.count()).toBe(1)
      // The log starts over with the reset itself.
      expect((await prisma.activityLog.findMany()).map((row) => row.action)).toEqual(['data.reset'])
      // Still signed in: the same session keeps working.
      expect((await request(app).get('/api/v1/backups').set(auth)).status).toBe(200)

      // Without keeping the price list, it goes too.
      const again = await request(app)
        .post(URL)
        .set(auth)
        .send({ password: 'password1', keepPriceList: false })
      expect(again.status).toBe(200)
      expect(await prisma.workCategory.count()).toBe(0)
    })

    it('requires SUPER and the right password', async () => {
      const prisma = getPrisma()
      await mkdir(dir, { recursive: true })
      await prisma.doctor.create({ data: { name: 'Dr. Stays' } })
      const body = { password: 'password1', keepPriceList: false }

      expect((await request(app).post(URL).send(body)).status).toBe(401)
      const user = await tokenFor('USER')
      expect(
        (await request(app).post(URL).set('Authorization', `Bearer ${user}`).send(body)).status,
      ).toBe(403)

      const admin = { Authorization: `Bearer ${await tokenFor('SUPER')}` }
      const wrong = await request(app)
        .post(URL)
        .set(admin)
        .send({ password: 'nope', keepPriceList: false })
      expect(wrong.status).toBe(403)
      expect(wrong.body.code).toBe('WRONG_PASSWORD')
      expect((await request(app).post(URL).set(admin).send({})).status).toBe(400)
      expect(await prisma.doctor.count()).toBe(1)
      expect(await prisma.backup.count()).toBe(0)
      await prisma.doctor.deleteMany()
    })
  })

  describe('fixes from the audit', () => {
    it('download link: streams the file once, without a sign-in header, then expires', async () => {
      const token = await tokenFor('SUPER')
      const auth = { Authorization: `Bearer ${token}` }
      const backup = await request(app).post('/api/v1/backups').set(auth).send({ format: 'SQL' })

      expect(
        (await request(app).post(`/api/v1/backups/${backup.body.id}/download-link`)).status,
      ).toBe(401)
      const link = await request(app)
        .post(`/api/v1/backups/${backup.body.id}/download-link`)
        .set(auth)
      expect(link.status).toBe(201)

      const file = await request(app).get(`/api/v1${link.body.path}`)
      expect(file.status).toBe(200)
      expect(file.headers['content-disposition']).toContain(backup.body.fileName)
      expect(file.text).toContain('TRUNCATE TABLE')

      const again = await request(app).get(`/api/v1${link.body.path}`)
      expect(again.status).toBe(403)
      expect(again.body.code).toBe('DOWNLOAD_LINK_EXPIRED')
    })

    it('restores a backup that lacks a newer column: the column gets its default', async () => {
      const prisma = getPrisma()
      const token = await tokenFor('SUPER')
      const auth = { Authorization: `Bearer ${token}` }
      const doctor = await prisma.doctor.create({
        data: { name: 'Dr. Old Backup', isActive: false },
      })
      const backup = await request(app).post('/api/v1/backups').set(auth).send({ format: 'JSON' })

      // Pretend the backup predates the `isActive` column: remove it from every doctor row.
      const file = path.join(backup.body.directory, backup.body.fileName)
      const { readFile, writeFile } = await import('node:fs/promises')
      const text = await readFile(file, 'utf8')
      const older = text.replace(/,"isActive":(true|false)/g, '')
      await writeFile(file, older)
      // Such a file was written as it is now, so its checksum is the one stored.
      await prisma.backup.update({
        where: { id: backup.body.id },
        data: { checksum: createHash('sha256').update(older).digest('hex') },
      })

      const restored = await request(app)
        .post(`/api/v1/backups/${backup.body.id}/restore`)
        .set(auth)
        .send({ confirm: true })
      expect(restored.status).toBe(200)
      // Not in the backup → the column's default (true), not a failed restore.
      expect(await prisma.doctor.findUnique({ where: { id: doctor.id } })).toMatchObject({
        name: 'Dr. Old Backup',
        isActive: true,
      })
    })

    it('refuses to restore a file changed since it was written, and changes nothing', async () => {
      const prisma = getPrisma()
      const token = await tokenFor('SUPER')
      const auth = { Authorization: `Bearer ${token}` }
      const doctor = await prisma.doctor.create({ data: { name: 'Dr. Original' } })
      const backup = await request(app).post('/api/v1/backups').set(auth).send({ format: 'JSON' })
      await prisma.doctor.update({ where: { id: doctor.id }, data: { name: 'Dr. Current' } })

      const file = path.join(backup.body.directory, backup.body.fileName)
      const { readFile, writeFile } = await import('node:fs/promises')
      const text = await readFile(file, 'utf8')
      await writeFile(file, text.replace('Dr. Original', 'Dr. Swapped'))

      const restored = await request(app)
        .post(`/api/v1/backups/${backup.body.id}/restore`)
        .set(auth)
        .send({ confirm: true })
      expect(restored.status).toBe(422)
      expect(restored.body.code).toBe('BACKUP_FILE_CHANGED')
      expect(await prisma.doctor.findUnique({ where: { id: doctor.id } })).toMatchObject({
        name: 'Dr. Current',
      })
    })

    it('settings report the last successful backup for the clinic screens', async () => {
      const token = await tokenFor('SUPER')
      const backup = await request(app)
        .post('/api/v1/backups')
        .set('Authorization', `Bearer ${token}`)
        .send({ format: 'DUMP' })
      const settings = await request(app).get('/api/v1/backup-settings')
      expect(settings.body.lastSuccessAt).toBe(backup.body.startedAt)
    })
  })
})
