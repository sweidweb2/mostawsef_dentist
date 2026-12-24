import { Readable } from 'node:stream'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { renderJson, renderSql } from '../../src/modules/backups/backups.format.js'
import {
  readBackupEntries,
  type RestoreEntry,
} from '../../src/modules/backups/backups.restore-reader.js'
import type { BackupFormat } from '../../src/modules/backups/backups.types.js'
import { AT, collect, fakeReader } from '../helpers/backups-fakes.js'

async function render(format: BackupFormat): Promise<Buffer> {
  const counts = { tableCount: 0, rowCount: 0 }
  const meta = { createdAt: AT, appName: 'App' }
  const text = await collect(
    format === 'JSON'
      ? renderJson(fakeReader(), meta, counts)
      : renderSql(fakeReader(), meta, counts),
  )
  return format === 'DUMP' ? gzipSync(text) : Buffer.from(text)
}

async function read(format: BackupFormat, bytes: Buffer | string): Promise<RestoreEntry[]> {
  const entries: RestoreEntry[] = []
  for await (const entry of readBackupEntries(format, Readable.from([Buffer.from(bytes)]))) {
    entries.push(entry)
  }
  return entries
}

/** Rows per table, parsed, in file order. */
function byTable(entries: RestoreEntry[]): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {}
  for (const entry of entries) {
    out[entry.table] = [...(out[entry.table] ?? []), ...(JSON.parse(entry.rows) as unknown[])]
  }
  return out
}

describe('restore reader', () => {
  it.each(['SQL', 'DUMP'] as const)(
    '%s: reads every INSERT back, parents first, quotes unescaped',
    async (format) => {
      const entries = await read(format, await render(format))

      expect(entries.map((e) => e.table)).toEqual(['doctors', 'doctors', 'works'])
      expect(entries.map((e) => e.count)).toEqual([1, 1, 1])
      expect(byTable(entries)).toEqual({
        doctors: [
          { id: 'd1', name: "Dr. O'Neil" },
          { id: 'd2', name: 'Sam' },
        ],
        works: [{ id: 'w1', doctorId: 'd1', total: 12.5 }],
      })
    },
  )

  it('JSON: reads every table of the document, including the migrations table', async () => {
    const entries = await read('JSON', await render('JSON'))
    expect(byTable(entries)).toEqual({
      _prisma_migrations: [{ migration_name: expect.any(String) }],
      doctors: [
        { id: 'd1', name: "Dr. O'Neil" },
        { id: 'd2', name: 'Sam' },
      ],
      works: [{ id: 'w1', doctorId: 'd1', total: 12.5 }],
    })
  })

  it('refuses a file that is not one of our backups', async () => {
    await expect(read('SQL', 'DROP TABLE patients;\n')).rejects.toMatchObject({
      code: 'BACKUP_FILE_INVALID',
      status: 422,
    })
    await expect(read('JSON', '{"tables":[]}')).rejects.toMatchObject({
      code: 'BACKUP_FILE_INVALID',
    })
    await expect(read('JSON', 'not json')).rejects.toMatchObject({ code: 'BACKUP_FILE_INVALID' })
  })

  it('refuses a tampered INSERT line instead of skipping it', async () => {
    const sql = (await render('SQL')).toString('utf8')
    const tampered = sql.replace(
      'INSERT INTO "works"',
      'INSERT INTO "works" SELECT 1; DROP TABLE patients; --',
    )
    await expect(read('SQL', tampered)).rejects.toMatchObject({ code: 'BACKUP_FILE_INVALID' })
  })

  it('reports a damaged compressed file as invalid, not as a server error', async () => {
    const dump = await render('DUMP')
    await expect(read('DUMP', dump.subarray(0, dump.length - 20))).rejects.toMatchObject({
      code: 'BACKUP_FILE_INVALID',
    })
  })
})
