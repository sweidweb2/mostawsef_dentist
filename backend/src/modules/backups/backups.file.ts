import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { Readable, Transform, type Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'

import { describeError } from '../../errors/error-sanitize.js'
import { getLogger } from '../../logging/index.js'
import { type RenderCounts, renderJson, renderSql, type SnapshotReader } from './backups.format.js'
import type { BackupResult } from './backups.repository.js'
import type { BackupStorage } from './backups.storage.js'
import { BACKUP_FILE_EXTENSIONS, type BackupFormat } from './backups.types.js'

/** A backup file's HTTP content type per format. */
export const CONTENT_TYPES: Record<BackupFormat, string> = {
  JSON: 'application/json',
  SQL: 'application/sql',
  DUMP: 'application/gzip',
}

/** `backup-20261223-101500-1a2b3c.sql.gz` — sortable, unique, no user input. */
export function buildFileName(format: BackupFormat, at: Date, suffix: string): string {
  const stamp = at
    .toISOString()
    .replace(/\.\d+Z$/, '')
    .replace(/[-:]/g, '')
    .replace('T', '-')
  return `backup-${stamp}-${suffix}${BACKUP_FILE_EXTENSIONS[format]}`
}

/** Renders the snapshot in `format`, gzips DUMP, and hashes/counts the bytes written. */
export async function writeBackupFile(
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

/**
 * Passes `source` through unchanged while hashing it (SHA-256 of the file's bytes, as
 * `writeBackupFile` measured them). `digest` is valid once the returned stream has been read to
 * the end. A read error of `source` reaches the returned stream.
 */
export function hashWhileReading(source: Readable): { stream: Readable; digest: () => string } {
  const hash = createHash('sha256')
  const stream = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk)
      callback(null, chunk)
    },
  })
  source.on('error', (error) => stream.destroy(error))
  source.pipe(stream)
  return { stream, digest: () => hash.digest('hex') }
}

/** Closes a file left open when the snapshot failed before writing (Windows can't delete it). */
export async function closeStream(stream: Writable | undefined): Promise<void> {
  if (!stream || stream.closed) return
  const closed = once(stream, 'close')
  stream.destroy()
  await closed
}

/** Removes a half-written file. Its own failure is logged: the backup error matters more. */
export async function discardFile(
  storage: BackupStorage,
  dir: string,
  fileName: string,
): Promise<void> {
  try {
    await storage.remove(dir, fileName)
  } catch (error) {
    getLogger().warn(
      { err: describeError(error), fileName },
      'could not remove a failed backup file',
    )
  }
}
