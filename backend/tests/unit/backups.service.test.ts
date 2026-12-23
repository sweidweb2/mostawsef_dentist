import { once } from 'node:events'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ActivityLogger } from '../../src/modules/activity-logs/index.js'
import {
  orderForRestore,
  renderJson,
  renderSql,
  type SnapshotReader,
} from '../../src/modules/backups/backups.format.js'
import type {
  BackupRecord,
  BackupsRepository,
} from '../../src/modules/backups/backups.repository.js'
import { buildFileName, createBackupsService } from '../../src/modules/backups/backups.service.js'
import { createLocalBackupStorage } from '../../src/modules/backups/backups.storage.js'

const AT = new Date('2026-12-23T10:15:00.000Z')

function fakeReader(): SnapshotReader {
  const data: Record<string, string[]> = {
    _prisma_migrations: ['{"migration_name":"20261223000100_backups"}'],
    doctors: ['{"id":"d1","name":"Dr. O\'Neil"}', '{"id":"d2","name":"Sam"}'],
    works: ['{"id":"w1","doctorId":"d1","total":12.50}'],
    empty: [],
  }
  return {
    schemaVersion: '20261223000100_backups',
    tables: Object.keys(data).map((name) => ({
      name,
      columns: [{ name: 'id', type: 'text', nullable: false }],
    })),
    async *rows(table) {
      const rows = data[table] ?? []
      // Two pages, to check the joins between pages.
      yield rows.slice(0, 1)
      yield rows.slice(1)
    },
  }
}

async function collect(source: AsyncIterable<string>): Promise<string> {
  let out = ''
  for await (const chunk of source) out += chunk
  return out
}

describe('backup rendering', () => {
  it('orders tables parents first, stable by name', () => {
    expect(
      orderForRestore(
        ['payments', 'works', 'doctors', 'patients', 'users'],
        [
          { child: 'payments', parent: 'works' },
          { child: 'works', parent: 'doctors' },
          { child: 'works', parent: 'patients' },
        ],
      ),
    ).toEqual(['doctors', 'patients', 'users', 'works', 'payments'])
  })

  it('JSON: one valid document with every table and its rows, values untouched', async () => {
    const counts = { tableCount: 0, rowCount: 0 }
    const text = await collect(renderJson(fakeReader(), { createdAt: AT, appName: 'App' }, counts))
    const doc = JSON.parse(text) as {
      format: string
      schemaVersion: string
      tables: { name: string; rows: unknown[]; rowCount: number }[]
    }

    expect(doc.format).toBe('mostawsef-dentist-backup')
    expect(doc.schemaVersion).toBe('20261223000100_backups')
    expect(doc.tables.map((t) => [t.name, t.rowCount])).toEqual([
      ['_prisma_migrations', 1],
      ['doctors', 2],
      ['works', 1],
      ['empty', 0],
    ])
    expect(doc.tables[1]?.rows).toEqual([
      { id: 'd1', name: "Dr. O'Neil" },
      { id: 'd2', name: 'Sam' },
    ])
    expect(text).toContain('"total":12.50') // decimals keep their exact text
    expect(counts).toEqual({ tableCount: 4, rowCount: 4 })
  })

  it('SQL: version guard, truncate, escaped inserts, migrations table not reloaded', async () => {
    const counts = { tableCount: 0, rowCount: 0 }
    const sql = await collect(renderSql(fakeReader(), { createdAt: AT, appName: 'App' }, counts))

    expect(sql).toContain("migration_name = '20261223000100_backups'")
    expect(sql).toContain('TRUNCATE TABLE "doctors", "works", "empty" CASCADE;')
    expect(sql).toContain(
      `INSERT INTO "doctors" SELECT * FROM json_populate_recordset(NULL::"doctors", '[{"id":"d2","name":"Sam"}]');`,
    )
    expect(sql).toContain(`'[{"id":"d1","name":"Dr. O''Neil"}]'`)
    expect(sql).not.toContain('INSERT INTO "_prisma_migrations"')
    expect(sql).not.toContain('INSERT INTO "empty"')
    expect(sql.indexOf('BEGIN;')).toBeLessThan(sql.indexOf('TRUNCATE'))
    expect(sql.trimEnd().endsWith('COMMIT;')).toBe(true)
    expect(counts).toEqual({ tableCount: 3, rowCount: 3 })
  })

  it('builds sortable file names with the format extension', () => {
    expect(buildFileName('DUMP', AT, 'abc123')).toBe('backup-20261223-101500-abc123.sql.gz')
    expect(buildFileName('JSON', AT, 'abc123')).toBe('backup-20261223-101500-abc123.json')
  })
})

function record(overrides: Partial<BackupRecord> = {}): BackupRecord {
  return {
    id: 'b1',
    format: 'SQL',
    status: 'RUNNING',
    fileName: 'backup-x.sql',
    sizeBytes: null,
    checksum: null,
    tableCount: null,
    rowCount: null,
    schemaVersion: null,
    error: null,
    startedAt: AT,
    finishedAt: null,
    createdBy: null,
    ...overrides,
  }
}

function fakeRepository(overrides: Partial<BackupsRepository> = {}) {
  const rows = new Map<string, BackupRecord>()
  const repository: BackupsRepository = {
    create: async (row) => {
      const created = record({ id: `b${rows.size + 1}`, ...row })
      rows.set(created.id, created)
      return created
    },
    findPage: async () => ({ items: [...rows.values()], total: rows.size }),
    findById: async (id) => rows.get(id) ?? null,
    markSucceeded: async (id, result) => {
      const done = record({
        ...rows.get(id),
        status: 'SUCCEEDED',
        finishedAt: AT,
        ...result,
        sizeBytes: BigInt(result.sizeBytes),
      })
      rows.set(id, done)
      return done
    },
    markFailed: async (id, reason) => {
      const row = rows.get(id)
      if (row) rows.set(id, { ...row, status: 'FAILED', error: reason })
    },
    failRunning: async () => 0,
    delete: async (id) => {
      rows.delete(id)
    },
    countStats: async () => ({
      total: 0,
      succeeded: 0,
      failed: 0,
      lastSuccessAt: null,
      totalSizeBytes: 0,
    }),
    snapshot: (read) => read(fakeReader()),
    ...overrides,
  }
  return { repository, rows }
}

describe('backups service', () => {
  let dir: string
  const activity = { record: vi.fn<ActivityLogger['record']>(async () => {}) }

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'backups-test-'))
    activity.record.mockClear()
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  })

  it('writes the file, stores size + checksum, and logs the activity', async () => {
    const { repository } = fakeRepository()
    const service = createBackupsService(
      repository,
      createLocalBackupStorage(dir),
      'App',
      activity,
      () => AT,
    )

    const backup = await service.create('DUMP', 'u1')

    expect(backup).toMatchObject({ status: 'SUCCEEDED', format: 'DUMP', fileAvailable: true })
    expect(backup.fileName).toMatch(/^backup-20261223-101500-[0-9a-f]{6}\.sql\.gz$/)
    expect(backup.checksum).toMatch(/^[0-9a-f]{64}$/)
    expect(backup.schemaVersion).toBe('20261223000100_backups')
    const bytes = await readFile(path.join(dir, backup.fileName))
    expect(backup.sizeBytes).toBe(bytes.length)
    expect(gunzipSync(bytes).toString('utf8')).toContain('INSERT INTO "doctors"')
    expect(activity.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'backup.create', entityId: backup.id }),
    )
  })

  it('reruns an earlier backup with its format', async () => {
    const { repository } = fakeRepository()
    const service = createBackupsService(repository, createLocalBackupStorage(dir), 'App')
    const first = await service.create('JSON', 'u1')

    const again = await service.rerun(first.id, 'u1')

    expect(again.id).not.toBe(first.id)
    expect(again.format).toBe('JSON')
    expect(await readdir(dir)).toHaveLength(2)
  })

  it('marks the row FAILED, removes the partial file and rethrows when the snapshot fails', async () => {
    const { repository, rows } = fakeRepository({
      snapshot: async () => {
        throw new Error('connection lost')
      },
    })
    const service = createBackupsService(repository, createLocalBackupStorage(dir), 'App', activity)

    await expect(service.create('SQL', 'u1')).rejects.toThrow('connection lost')

    const [row] = [...rows.values()]
    expect(row).toMatchObject({ status: 'FAILED', error: 'Error: connection lost' })
    expect(await readdir(dir)).toEqual([])
    expect(activity.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'backup.create', outcome: 'FAILURE' }),
    )
  })

  it('refuses a second backup while one is running', async () => {
    let release: () => void = () => {}
    let started = false
    const { repository } = fakeRepository({
      snapshot: async (read) => {
        started = true
        await new Promise<void>((resolve) => (release = resolve))
        return read(fakeReader())
      },
    })
    const service = createBackupsService(repository, createLocalBackupStorage(dir), 'App')

    const first = service.create('SQL', 'u1')
    await vi.waitFor(() => expect(started).toBe(true))
    await expect(service.create('SQL', 'u1')).rejects.toMatchObject({
      status: 409,
      code: 'BACKUP_IN_PROGRESS',
    })
    release()
    await expect(first).resolves.toMatchObject({ status: 'SUCCEEDED' })
  })

  it('without a backup folder: lists history but refuses new backups', async () => {
    const { repository } = fakeRepository()
    const service = createBackupsService(repository, null, 'App')

    await expect(service.list({ page: 1, limit: 20 })).resolves.toMatchObject({ data: [] })
    await expect(service.create('JSON', 'u1')).rejects.toMatchObject({
      status: 503,
      code: 'BACKUPS_DISABLED',
    })
  })

  it('downloads only finished backups whose file still exists', async () => {
    const { repository, rows } = fakeRepository()
    const storage = createLocalBackupStorage(dir)
    const service = createBackupsService(repository, storage, 'App', activity)
    const backup = await service.create('JSON', 'u1')

    const download = await service.openDownload(backup.id)
    // Wait for the file handle to close: Windows can't delete a file that is still open.
    const closed = once(download.stream, 'close')
    download.stream.destroy()
    await closed
    expect(download).toMatchObject({ fileName: backup.fileName, contentType: 'application/json' })

    await storage.remove(backup.fileName)
    await expect(service.openDownload(backup.id)).rejects.toMatchObject({
      code: 'BACKUP_FILE_MISSING',
    })
    rows.set('b9', record({ id: 'b9', status: 'FAILED' }))
    await expect(service.openDownload('b9')).rejects.toMatchObject({ code: 'BACKUP_NOT_READY' })
  })

  it('deletes the row and its file', async () => {
    const { repository, rows } = fakeRepository()
    const service = createBackupsService(repository, createLocalBackupStorage(dir), 'App')
    const backup = await service.create('SQL', 'u1')

    await service.remove(backup.id)

    expect(rows.size).toBe(0)
    expect(await readdir(dir)).toEqual([])
    await expect(service.remove('missing')).rejects.toMatchObject({ code: 'BACKUP_NOT_FOUND' })
  })
})

describe('local backup storage', () => {
  it('refuses file names that could leave the folder', async () => {
    const storage = createLocalBackupStorage(os.tmpdir())
    await expect(storage.exists('../secrets.json')).rejects.toThrow('Invalid backup file name')
    await expect(storage.exists('a/b.json')).rejects.toThrow('Invalid backup file name')
  })
})
