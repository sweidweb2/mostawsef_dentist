/**
 * Reads a backup file back into `{ table, rows }` batches for a restore.
 *
 * Only this app's own formats are accepted, and nothing in the file is ever executed: the JSON
 * document's rows, or the `json_populate_recordset('…')` literal of each SQL `INSERT` line, become
 * a JSON array that the repository passes to PostgreSQL as a bound parameter. Every other SQL line
 * (comments, SET, BEGIN, TRUNCATE, the version check, COMMIT) is skipped; an unexpected `INSERT`
 * makes the whole file invalid.
 */
import { createInterface } from 'node:readline'
import type { Readable } from 'node:stream'
import { createGunzip } from 'node:zlib'

import { AppError } from '../../errors/app-error.js'
import { BACKUP_DOCUMENT_FORMAT } from './backups.format.js'
import type { BackupFormat } from './backups.types.js'

/** One batch of rows for one table, as JSON array text. */
export type RestoreEntry = { table: string; rows: string; count: number }

/** Rows per batch when reading a JSON document. */
const BATCH_SIZE = 500

const INSERT_LINE =
  /^INSERT INTO "((?:[^"]|"")+)" SELECT \* FROM json_populate_recordset\(NULL::"(?:[^"]|"")+", '((?:[^']|'')*)'\);$/

const invalidFile = (detail: string) =>
  new AppError(
    'BACKUP_FILE_INVALID',
    `This file is not a readable backup made by this app (${detail})`,
    422,
  )

type BackupDocument = {
  format?: unknown
  tables?: { name?: unknown; rows?: unknown }[]
}

async function readAll(stream: Readable): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

async function* readJson(stream: Readable): AsyncGenerator<RestoreEntry> {
  let doc: BackupDocument
  try {
    doc = JSON.parse(await readAll(stream)) as BackupDocument
  } catch {
    throw invalidFile('not valid JSON')
  }
  if (doc.format !== BACKUP_DOCUMENT_FORMAT || !Array.isArray(doc.tables)) {
    throw invalidFile('unknown JSON document')
  }
  for (const table of doc.tables) {
    if (typeof table.name !== 'string' || !Array.isArray(table.rows)) {
      throw invalidFile('a table entry is malformed')
    }
    for (let i = 0; i < table.rows.length; i += BATCH_SIZE) {
      const batch = table.rows.slice(i, i + BATCH_SIZE)
      yield { table: table.name, rows: JSON.stringify(batch), count: batch.length }
    }
  }
}

/** Number of objects in a JSON array text, without parsing values (counts top-level `{`). */
function countRows(arrayText: string): number {
  let depth = 0
  let count = 0
  let inString = false
  for (let i = 0; i < arrayText.length; i += 1) {
    const char = arrayText[i]
    if (inString) {
      if (char === '\\') i += 1
      else if (char === '"') inString = false
    } else if (char === '"') inString = true
    else if (char === '{' || char === '[') {
      if (char === '{' && depth === 1) count += 1
      depth += 1
    } else if (char === '}' || char === ']') depth -= 1
  }
  return count
}

async function* readSql(stream: Readable): AsyncGenerator<RestoreEntry> {
  const lines = createInterface({ input: stream, crlfDelay: Infinity })
  let first = true
  for await (const line of lines) {
    if (first) {
      first = false
      if (!/^-- .*database backup/.test(line)) throw invalidFile('missing backup header')
    }
    if (!line.startsWith('INSERT ')) continue
    const match = INSERT_LINE.exec(line)
    if (!match) throw invalidFile('unexpected INSERT statement')
    const table = match[1]!.replace(/""/g, '"')
    const rows = match[2]!.replace(/''/g, "'")
    yield { table, rows, count: countRows(rows) }
  }
  if (first) throw invalidFile('empty file')
}

export async function* readBackupEntries(
  format: BackupFormat,
  stream: Readable,
): AsyncGenerator<RestoreEntry> {
  if (format === 'JSON') {
    yield* readJson(stream)
    return
  }
  const source = format === 'DUMP' ? stream.pipe(createGunzip()) : stream
  // A truncated or corrupted gzip fails mid-read: the file is damaged, not the server.
  stream.on('error', (error) => source.destroy(error))
  try {
    yield* readSql(source)
  } catch (error) {
    if (error instanceof AppError) throw error
    throw invalidFile('the file is damaged')
  }
}
