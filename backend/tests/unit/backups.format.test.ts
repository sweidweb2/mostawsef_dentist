import { describe, expect, it } from 'vitest'

import { orderForRestore, renderJson, renderSql } from '../../src/modules/backups/backups.format.js'
import { buildFileName } from '../../src/modules/backups/backups.service.js'
import { AT, collect, fakeReader, SCHEMA_VERSION } from '../helpers/backups-fakes.js'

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
    expect(doc.schemaVersion).toBe(SCHEMA_VERSION)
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

    expect(sql).toContain(`migration_name = '${SCHEMA_VERSION}'`)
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
