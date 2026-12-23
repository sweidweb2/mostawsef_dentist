import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { Readable, Transform, type Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'

import { toPage } from '../../../../shared/src/page.js'
import { AppError, conflict, notFound, serviceUnavailable } from '../../errors/app-error.js'
import { describeError } from '../../errors/error-sanitize.js'
import { getLogger } from '../../logging/index.js'
import { ActivityActions, type ActivityLogger } from '../activity-logs/index.js'
import { type RenderCounts, renderJson, renderSql, type SnapshotReader } from './backups.format.js'
import type { BackupRecord, BackupResult, BackupsRepository } from './backups.repository.js'
import type { ListBackupsQuery } from './backups.schema.js'
import type { BackupStorage } from './backups.storage.js'
import {
  BACKUP_FILE_EXTENSIONS,
  type BackupDto,
  type BackupFormat,
  type BackupStats,
  type Paginated,
} from './backups.types.js'

export type BackupDownload = {
  fileName: string
  contentType: string
  size: number
  stream: Readable
}

export type BackupsService = {
  list: (query: ListBackupsQuery) => Promise<Paginated<BackupDto>>
  stats: () => Promise<BackupStats>
  /** Takes a backup now. Throws (after recording the FAILED row) when it fails. */
  create: (format: BackupFormat, actorId: string | null) => Promise<BackupDto>
  /** Takes a new backup with the same format as an earlier one. */
  rerun: (id: string, actorId: string | null) => Promise<BackupDto>
  openDownload: (id: string) => Promise<BackupDownload>
  remove: (id: string) => Promise<void>
}

const CONTENT_TYPES: Record<BackupFormat, string> = {
  JSON: 'application/json',
  SQL: 'application/sql',
  DUMP: 'application/gzip',
}

const INTERRUPTED = 'Interrupted: the app stopped before the backup finished'
const MAX_REASON_LENGTH = 300

const backupNotFound = () => notFound('Backup not found', 'BACKUP_NOT_FOUND')

const backupsDisabled = () =>
  serviceUnavailable(
    'BACKUPS_DISABLED',
    'Backups are not available on this server (no backup folder is configured)',
  )

/** `backup-20261223-101500-1a2b3c.sql.gz` — sortable, unique, no user input. */
export function buildFileName(format: BackupFormat, at: Date, suffix: string): string {
  const stamp = at
    .toISOString()
    .replace(/\.\d+Z$/, '')
    .replace(/[-:]/g, '')
    .replace('T', '-')
  return `backup-${stamp}-${suffix}${BACKUP_FILE_EXTENSIONS[format]}`
}

function toDto(row: BackupRecord, fileAvailable: boolean): BackupDto {
  return {
    id: row.id,
    format: row.format,
    status: row.status,
    fileName: row.fileName,
    sizeBytes: row.sizeBytes === null ? null : Number(row.sizeBytes),
    checksum: row.checksum,
    tableCount: row.tableCount,
    rowCount: row.rowCount,
    schemaVersion: row.schemaVersion,
    error: row.error,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    createdBy: row.createdBy,
    fileAvailable,
  }
}

function failureReason(error: unknown): string {
  const safe = describeError(error)
  const reason = error instanceof AppError ? safe.message : `${safe.name}: ${safe.message}`
  return reason.slice(0, MAX_REASON_LENGTH)
}

/** Renders the snapshot in `format`, gzips DUMP, and hashes/counts the bytes written. */
async function writeBackupFile(
  reader: SnapshotReader,
  format: BackupFormat,
  output: Writable,
  meta: { createdAt: Date; appName: string },
): Promise<Omit<BackupResult, 'schemaVersion'>> {
  const counts: RenderCounts = { tableCount: 0, rowCount: 0 }
  const render = format === 'JSON' ? renderJson : renderSql
  const hash = createHash('sha256')
  let sizeBytes = 0
  const measure = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk)
      sizeBytes += chunk.length
      callback(null, chunk)
    },
  })

  const source = Readable.from(render(reader, meta, counts))
  if (format === 'DUMP') {
    await pipeline(source, createGzip(), measure, output)
  } else {
    await pipeline(source, measure, output)
  }
  return { ...counts, sizeBytes, checksum: hash.digest('hex') }
}

export function createBackupsService(
  repository: BackupsRepository,
  /** null = no backup folder configured: history still lists, new backups are refused. */
  storage: BackupStorage | null,
  appName: string,
  activity?: ActivityLogger,
  /** Injectable clock (tests). */
  now: () => Date = () => new Date(),
): BackupsService {
  /** One backup at a time (the API is a single process). */
  let running = false

  async function requireRow(id: string): Promise<BackupRecord> {
    const row = await repository.findById(id)
    if (!row) throw backupNotFound()
    return row
  }

  async function create(
    format: BackupFormat,
    actorId: string | null,
    sourceId?: string,
  ): Promise<BackupDto> {
    if (!storage) throw backupsDisabled()
    if (running) throw conflict('A backup is already running', 'BACKUP_IN_PROGRESS')
    running = true
    try {
      // Nothing runs in this process, so a RUNNING row is left from a stopped app.
      await repository.failRunning(INTERRUPTED)

      const createdAt = now()
      const fileName = buildFileName(format, createdAt, randomBytes(3).toString('hex'))
      const row = await repository.create({ format, fileName, createdById: actorId })

      let output: Writable | undefined
      try {
        output = await storage.openWrite(fileName)
        const file = output
        let schemaVersion: string | null = null
        const written = await repository.snapshot((reader) => {
          schemaVersion = reader.schemaVersion
          return writeBackupFile(reader, format, file, { createdAt, appName })
        })
        const done = await repository.markSucceeded(row.id, { ...written, schemaVersion })
        await activity?.record({
          action: ActivityActions.BACKUP_CREATE,
          entity: 'backup',
          entityId: row.id,
          meta: {
            format,
            tables: written.tableCount,
            rows: written.rowCount,
            bytes: written.sizeBytes,
            ...(sourceId ? { sourceId } : {}),
          },
        })
        return toDto(done, true)
      } catch (error) {
        await closeStream(output)
        await discardFile(storage, fileName)
        await repository.markFailed(row.id, failureReason(error))
        await activity?.record({
          action: ActivityActions.BACKUP_CREATE,
          entity: 'backup',
          entityId: row.id,
          outcome: 'FAILURE',
          meta: { format, reason: describeError(error).name },
        })
        // The error middleware reports it to System errors (once).
        throw error
      }
    } finally {
      running = false
    }
  }

  return {
    async list(query) {
      const { items, total } = await repository.findPage(query)
      const available = await Promise.all(
        items.map((row) =>
          storage && row.status === 'SUCCEEDED' ? storage.exists(row.fileName) : false,
        ),
      )
      return toPage(
        items.map((row, i) => toDto(row, available[i] ?? false)),
        total,
        query,
      )
    },

    async stats() {
      const counts = await repository.countStats()
      return { ...counts, lastSuccessAt: counts.lastSuccessAt?.toISOString() ?? null }
    },

    create: (format, actorId) => create(format, actorId),

    async rerun(id, actorId) {
      const source = await requireRow(id)
      return create(source.format, actorId, source.id)
    },

    async openDownload(id) {
      if (!storage) throw backupsDisabled()
      const row = await requireRow(id)
      if (row.status !== 'SUCCEEDED') {
        throw conflict('This backup has no file to download', 'BACKUP_NOT_READY')
      }
      const file = await storage.openRead(row.fileName)
      if (!file) {
        throw notFound('The backup file is no longer on this computer', 'BACKUP_FILE_MISSING')
      }
      await activity?.record({
        action: ActivityActions.BACKUP_DOWNLOAD,
        entity: 'backup',
        entityId: row.id,
        meta: { format: row.format },
      })
      return {
        fileName: row.fileName,
        contentType: CONTENT_TYPES[row.format],
        size: file.size,
        stream: file.stream,
      }
    },

    async remove(id) {
      const row = await requireRow(id)
      if (row.status === 'RUNNING' && running) {
        throw conflict('Wait for the backup to finish before deleting it', 'BACKUP_IN_PROGRESS')
      }
      if (storage) await storage.remove(row.fileName)
      await repository.delete(row.id)
      await activity?.record({
        action: ActivityActions.BACKUP_DELETE,
        entity: 'backup',
        entityId: row.id,
        meta: { format: row.format, status: row.status },
      })
    },
  }
}

/** Closes a file left open when the snapshot failed before writing (Windows can't delete it). */
async function closeStream(stream: Writable | undefined): Promise<void> {
  if (!stream || stream.closed) return
  const closed = once(stream, 'close')
  stream.destroy()
  await closed
}

/** Removes a half-written file. Its own failure is logged: the backup error matters more. */
async function discardFile(storage: BackupStorage, fileName: string): Promise<void> {
  try {
    await storage.remove(fileName)
  } catch (error) {
    getLogger().warn(
      { err: describeError(error), fileName },
      'could not remove a failed backup file',
    )
  }
}
