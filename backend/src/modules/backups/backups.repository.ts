import { prisma } from '../../database/prisma.js'
import type { Prisma } from '../../generated/prisma/client.js'
import {
  MIGRATIONS_TABLE,
  orderForRestore,
  quoteIdent,
  type SnapshotReader,
  type TableColumn,
} from './backups.format.js'
import type { ListBackupsQuery } from './backups.schema.js'
import type { BackupFormat } from './backups.types.js'

const backupSelect = {
  id: true,
  format: true,
  status: true,
  fileName: true,
  sizeBytes: true,
  checksum: true,
  tableCount: true,
  rowCount: true,
  schemaVersion: true,
  error: true,
  startedAt: true,
  finishedAt: true,
  createdBy: { select: { id: true, email: true } },
} satisfies Prisma.BackupSelect

export type BackupRecord = Prisma.BackupGetPayload<{ select: typeof backupSelect }>

export type BackupResult = {
  sizeBytes: number
  checksum: string
  tableCount: number
  rowCount: number
  schemaVersion: string | null
}

export type BackupsRepository = {
  create: (row: {
    format: BackupFormat
    fileName: string
    createdById: string | null
  }) => Promise<BackupRecord>
  findPage: (query: ListBackupsQuery) => Promise<{ items: BackupRecord[]; total: number }>
  findById: (id: string) => Promise<BackupRecord | null>
  markSucceeded: (id: string, result: BackupResult) => Promise<BackupRecord>
  markFailed: (id: string, reason: string) => Promise<void>
  /** Rows left RUNNING by a run that never finished (the app stopped). Returns how many. */
  failRunning: (reason: string) => Promise<number>
  delete: (id: string) => Promise<void>
  countStats: () => Promise<{
    total: number
    succeeded: number
    failed: number
    lastSuccessAt: Date | null
    totalSizeBytes: number
  }>
  /**
   * Runs `read` inside one read-only REPEATABLE READ transaction, so every table is read at the
   * same instant (a consistent backup while the clinic keeps working).
   */
  snapshot: <T>(read: (reader: SnapshotReader) => Promise<T>) => Promise<T>
}

/** Rows fetched per query while reading a table. */
const PAGE_SIZE = 500
/** A backup of a big database can take a while; the transaction must outlive it. */
const SNAPSHOT_TIMEOUT_MS = 30 * 60_000

type Tx = Prisma.TransactionClient

async function listTables(tx: Tx): Promise<string[]> {
  const rows = await tx.$queryRaw<{ name: string }[]>`
    SELECT c.relname AS name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = current_schema() AND c.relkind = 'r' AND NOT c.relispartition`
  return rows.map((row) => row.name)
}

async function listReferences(tx: Tx): Promise<{ child: string; parent: string }[]> {
  return tx.$queryRaw<{ child: string; parent: string }[]>`
    SELECT child.relname AS child, parent.relname AS parent
    FROM pg_constraint con
    JOIN pg_class child ON child.oid = con.conrelid
    JOIN pg_class parent ON parent.oid = con.confrelid
    JOIN pg_namespace n ON n.oid = child.relnamespace
    WHERE con.contype = 'f' AND n.nspname = current_schema()`
}

async function listColumns(tx: Tx): Promise<Map<string, TableColumn[]>> {
  const rows = await tx.$queryRaw<
    { table: string; name: string; type: string; nullable: boolean }[]
  >`
    SELECT table_name AS "table",
           column_name AS name,
           CASE WHEN data_type = 'USER-DEFINED' THEN udt_name ELSE data_type END AS type,
           is_nullable = 'YES' AS nullable
    FROM information_schema.columns
    WHERE table_schema = current_schema()
    ORDER BY table_name, ordinal_position`
  const byTable = new Map<string, TableColumn[]>()
  for (const { table, ...column } of rows) {
    byTable.set(table, [...(byTable.get(table) ?? []), column])
  }
  return byTable
}

async function readSchemaVersion(tx: Tx, tables: readonly string[]): Promise<string | null> {
  if (!tables.includes(MIGRATIONS_TABLE)) return null
  const rows = await tx.$queryRawUnsafe<{ name: string }[]>(
    `SELECT migration_name AS name FROM ${quoteIdent(MIGRATIONS_TABLE)}
     WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
     ORDER BY migration_name DESC LIMIT 1`,
  )
  return rows[0]?.name ?? null
}

let cursorSeq = 0

/**
 * Pages through a table with a server-side cursor: one sequential scan in total (linear), inside
 * the snapshot. (Keyset paging on `ctid` re-sorts the remaining rows for every page: quadratic.)
 * The cursor is closed after the last page; when reading stops early because the backup failed,
 * the transaction's end closes it, so a CLOSE on an aborted transaction can't hide the real error.
 */
async function* readRows(tx: Tx, table: string): AsyncGenerator<string[]> {
  const cursor = `backup_rows_${++cursorSeq}`
  // `table` comes from pg_class (never from a request) and is quoted.
  await tx.$executeRawUnsafe(
    `DECLARE ${cursor} NO SCROLL CURSOR FOR SELECT row_to_json(t)::text AS j FROM ${quoteIdent(table)} t`,
  )
  for (;;) {
    const rows = await tx.$queryRawUnsafe<{ j: string }[]>(`FETCH ${PAGE_SIZE} FROM ${cursor}`)
    if (rows.length > 0) yield rows.map((row) => row.j)
    if (rows.length < PAGE_SIZE) break
  }
  await tx.$executeRawUnsafe(`CLOSE ${cursor}`)
}

export function createBackupsRepository(): BackupsRepository {
  return {
    create: (row) => prisma.backup.create({ data: row, select: backupSelect }),

    async findPage(query) {
      const where: Prisma.BackupWhereInput = {
        ...(query.status ? { status: query.status } : {}),
        ...(query.format ? { format: query.format } : {}),
      }
      const [items, total] = await Promise.all([
        prisma.backup.findMany({
          where,
          select: backupSelect,
          orderBy: { startedAt: 'desc' },
          skip: (query.page - 1) * query.limit,
          take: query.limit,
        }),
        prisma.backup.count({ where }),
      ])
      return { items, total }
    },

    findById: (id) => prisma.backup.findUnique({ where: { id }, select: backupSelect }),

    markSucceeded: (id, result) =>
      prisma.backup.update({
        where: { id },
        data: {
          status: 'SUCCEEDED',
          finishedAt: new Date(),
          sizeBytes: BigInt(result.sizeBytes),
          checksum: result.checksum,
          tableCount: result.tableCount,
          rowCount: result.rowCount,
          schemaVersion: result.schemaVersion,
          error: null,
        },
        select: backupSelect,
      }),

    async markFailed(id, reason) {
      await prisma.backup.updateMany({
        where: { id },
        data: { status: 'FAILED', finishedAt: new Date(), error: reason },
      })
    },

    async failRunning(reason) {
      const result = await prisma.backup.updateMany({
        where: { status: 'RUNNING' },
        data: { status: 'FAILED', finishedAt: new Date(), error: reason },
      })
      return result.count
    },

    async delete(id) {
      await prisma.backup.deleteMany({ where: { id } })
    },

    async countStats() {
      const [total, succeeded, failed, last, size] = await Promise.all([
        prisma.backup.count(),
        prisma.backup.count({ where: { status: 'SUCCEEDED' } }),
        prisma.backup.count({ where: { status: 'FAILED' } }),
        prisma.backup.findFirst({
          where: { status: 'SUCCEEDED' },
          orderBy: { startedAt: 'desc' },
          select: { startedAt: true },
        }),
        prisma.backup.aggregate({ where: { status: 'SUCCEEDED' }, _sum: { sizeBytes: true } }),
      ])
      return {
        total,
        succeeded,
        failed,
        lastSuccessAt: last?.startedAt ?? null,
        totalSizeBytes: Number(size._sum.sizeBytes ?? 0),
      }
    },

    snapshot(read) {
      return prisma.$transaction(
        async (tx) => {
          await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY')
          const names = await listTables(tx)
          // One connection: queries run one after another.
          const references = await listReferences(tx)
          const columns = await listColumns(tx)
          const schemaVersion = await readSchemaVersion(tx, names)
          return read({
            schemaVersion,
            tables: orderForRestore(names, references).map((name) => ({
              name,
              columns: columns.get(name) ?? [],
            })),
            rows: (table) => readRows(tx, table),
          })
        },
        { isolationLevel: 'RepeatableRead', maxWait: 10_000, timeout: SNAPSHOT_TIMEOUT_MS },
      )
    },
  }
}
