import type { SnapshotReader } from '../../src/modules/backups/backups.format.js'
import type {
  BackupRecord,
  BackupsRepository,
} from '../../src/modules/backups/backups.repository.js'
import type { RestoreEntry } from '../../src/modules/backups/backups.restore-reader.js'
import type { BackupSettingsInput } from '../../src/modules/backups/backups.types.js'

export const AT = new Date('2026-12-23T10:15:00.000Z')
export const SCHEMA_VERSION = '20261224000000_backup_settings'

/** A small database: a migrations table, two related tables (with a quote to escape), an empty one. */
export const FAKE_DATA: Record<string, string[]> = {
  _prisma_migrations: [`{"migration_name":"${SCHEMA_VERSION}"}`],
  doctors: ['{"id":"d1","name":"Dr. O\'Neil"}', '{"id":"d2","name":"Sam"}'],
  works: ['{"id":"w1","doctorId":"d1","total":12.50}'],
  empty: [],
}

export function fakeReader(data: Record<string, string[]> = FAKE_DATA): SnapshotReader {
  return {
    schemaVersion: SCHEMA_VERSION,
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

export async function collect(source: AsyncIterable<string>): Promise<string> {
  let out = ''
  for await (const chunk of source) out += chunk
  return out
}

export function record(overrides: Partial<BackupRecord> = {}): BackupRecord {
  return {
    id: 'b1',
    format: 'SQL',
    status: 'RUNNING',
    trigger: 'MANUAL',
    fileName: 'backup-x.sql',
    directory: null,
    usedFallback: false,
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

/** In-memory repository; `restored` collects what a restore would have inserted. */
export function fakeRepository(overrides: Partial<BackupsRepository> = {}) {
  const rows = new Map<string, BackupRecord>()
  const state = {
    settings: null as BackupSettingsInput | null,
    restored: [] as RestoreEntry[],
    restoreKeep: null as ReadonlySet<string> | null,
    reset: null as { keep: ReadonlySet<string>; keepUserId: string } | null,
    schemaVersion: SCHEMA_VERSION as string | null,
  }
  let seq = 0
  const repository: BackupsRepository = {
    create: async (row) => {
      seq += 1
      const created = record({ id: `b${seq}`, startedAt: new Date(AT.getTime() + seq), ...row })
      rows.set(created.id, created)
      return created
    },
    findPage: async () => ({ items: [...rows.values()].reverse(), total: rows.size }),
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
      total: rows.size,
      succeeded: 0,
      failed: 0,
      lastSuccessAt: null,
      totalSizeBytes: 0,
    }),
    snapshot: (read) => read(fakeReader()),
    lastSuccessAt: async () => {
      const ok = [...rows.values()].filter((row) => row.status === 'SUCCEEDED')
      return ok.length ? ok[ok.length - 1]!.startedAt : null
    },
    findAutomaticBeyond: async (keep, status) =>
      [...rows.values()]
        .filter(
          (row) => ['ON_START', 'DAILY', 'ON_CLOSE'].includes(row.trigger) && row.status === status,
        )
        .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
        .slice(keep),
    readSettings: async () => (state.settings ? { value: state.settings, updatedAt: AT } : null),
    saveSettings: async (value) => {
      state.settings = value
    },
    currentSchemaVersion: async () => state.schemaVersion,
    restore: async (entries, keep) => {
      state.restoreKeep = keep
      const tables = new Set<string>()
      let rowCount = 0
      for await (const entry of entries) {
        if (keep.has(entry.table)) continue
        state.restored.push(entry)
        tables.add(entry.table)
        rowCount += entry.count
      }
      return { tableCount: tables.size, rowCount }
    },
    reset: async (keep, keepUserId) => {
      state.reset = { keep, keepUserId }
      return { tableCount: 12, rowCount: 40, usersRemoved: 2 }
    },
    ...overrides,
  }
  return { repository, rows, state }
}
