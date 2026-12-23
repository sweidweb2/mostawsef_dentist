/**
 * Backup file rendering — pure: turns a database snapshot into the text of a backup file.
 * No Prisma, no file system; the service pipes the output to storage (gzip for DUMP).
 *
 * Every format holds the data of every table. Rows arrive as `row_to_json` text and are
 * written as they are (never parsed), so numbers, dates and JSON keep their exact value.
 *
 * - JSON: one document `{ format, version, createdAt, schemaVersion, tables: [{ name, columns,
 *   rows, rowCount }] }` — readable by any tool.
 * - SQL / DUMP: a psql script. It checks the target database is migrated to the backup's
 *   schema version, empties every table and reloads the rows in one transaction, parents before
 *   children (`json_populate_recordset` casts each value back to its column type).
 */

export type TableColumn = { name: string; type: string; nullable: boolean }

export type SnapshotTable = { name: string; columns: TableColumn[] }

/** One consistent, read-only view of the database (see the repository's `snapshot`). */
export type SnapshotReader = {
  /** Last applied migration, or null when the database has no migrations table. */
  schemaVersion: string | null
  /** Every table, parents before children. */
  tables: SnapshotTable[]
  /** A table's rows as JSON text, in pages. */
  rows: (table: string) => AsyncIterable<string[]>
}

/** Filled in while rendering — read it once the output has been fully consumed. */
export type RenderCounts = { tableCount: number; rowCount: number }

export type RenderMeta = { createdAt: Date; appName: string }

export const BACKUP_DOCUMENT_FORMAT = 'mostawsef-dentist-backup'
export const BACKUP_DOCUMENT_VERSION = 1

/** Prisma's migration history: describes the schema, so the SQL script checks it, never reloads it. */
export const MIGRATIONS_TABLE = '_prisma_migrations'

export function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`
}

/** Standard SQL string literal (the script turns `standard_conforming_strings` on). */
export function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

/**
 * Orders tables so every table comes after the tables it references (restore order).
 * Ties and cycles fall back to name order, so the output is stable.
 */
export function orderForRestore(
  tables: readonly string[],
  references: readonly { child: string; parent: string }[],
): string[] {
  const names = [...tables].sort()
  const known = new Set(names)
  const parentsOf = new Map(names.map((name) => [name, new Set<string>()]))
  for (const { child, parent } of references) {
    if (child !== parent && known.has(child) && known.has(parent)) parentsOf.get(child)?.add(parent)
  }

  const ordered: string[] = []
  const placed = new Set<string>()
  while (ordered.length < names.length) {
    const ready = names.find(
      (name) => !placed.has(name) && [...(parentsOf.get(name) ?? [])].every((p) => placed.has(p)),
    )
    // A reference cycle: place the first remaining table (the script defers nothing, so a real
    // cycle would need deferrable constraints — the schema has none).
    const next = ready ?? names.find((name) => !placed.has(name))
    if (!next) break
    ordered.push(next)
    placed.add(next)
  }
  return ordered
}

export async function* renderJson(
  reader: SnapshotReader,
  meta: RenderMeta,
  counts: RenderCounts,
): AsyncGenerator<string> {
  const head = {
    format: BACKUP_DOCUMENT_FORMAT,
    version: BACKUP_DOCUMENT_VERSION,
    app: meta.appName,
    createdAt: meta.createdAt.toISOString(),
    schemaVersion: reader.schemaVersion,
  }
  yield `${JSON.stringify(head, null, 2).slice(0, -2)},\n  "tables": [`

  for (const [index, table] of reader.tables.entries()) {
    yield `${index === 0 ? '' : ','}\n    {\n      "name": ${JSON.stringify(table.name)},\n`
    yield `      "columns": ${JSON.stringify(table.columns)},\n      "rows": [`
    let tableRows = 0
    for await (const page of reader.rows(table.name)) {
      if (page.length === 0) continue
      yield `${tableRows === 0 ? '' : ','}\n        ${page.join(',\n        ')}`
      tableRows += page.length
    }
    yield `${tableRows === 0 ? '' : '\n      '}],\n      "rowCount": ${tableRows}\n    }`
    counts.tableCount += 1
    counts.rowCount += tableRows
  }

  yield `${reader.tables.length === 0 ? '' : '\n  '}]\n}\n`
}

export async function* renderSql(
  reader: SnapshotReader,
  meta: RenderMeta,
  counts: RenderCounts,
): AsyncGenerator<string> {
  const tables = reader.tables.filter((table) => table.name !== MIGRATIONS_TABLE)
  const version = reader.schemaVersion

  yield [
    `-- ${meta.appName} database backup (data of every table)`,
    `-- Created: ${meta.createdAt.toISOString()}`,
    `-- Schema version (last migration): ${version ?? 'unknown'}`,
    '--',
    '-- Restore into a database migrated to this schema version (start the app once on it).',
    '-- It REPLACES the data of every table, in one transaction:',
    '--   psql -v ON_ERROR_STOP=1 -d <database> -f <this file>',
    '',
    "SET client_encoding = 'UTF8';",
    'SET standard_conforming_strings = on;',
    '',
    'BEGIN;',
    '',
  ].join('\n')

  if (version) {
    yield [
      'DO $restore_check$',
      'BEGIN',
      `  IF NOT EXISTS (SELECT 1 FROM ${quoteIdent(MIGRATIONS_TABLE)}`,
      `                 WHERE migration_name = ${quoteLiteral(version)} AND finished_at IS NOT NULL) THEN`,
      `    RAISE EXCEPTION 'This backup needs a database migrated to %', ${quoteLiteral(version)};`,
      '  END IF;',
      'END',
      '$restore_check$;',
      '',
      '',
    ].join('\n')
  }

  if (tables.length > 0) {
    yield `TRUNCATE TABLE ${tables.map((t) => quoteIdent(t.name)).join(', ')} CASCADE;\n`
  }

  for (const table of tables) {
    const name = quoteIdent(table.name)
    yield `\n-- ${table.name}\n`
    let tableRows = 0
    for await (const page of reader.rows(table.name)) {
      if (page.length === 0) continue
      yield `INSERT INTO ${name} SELECT * FROM json_populate_recordset(NULL::${name}, ${quoteLiteral(`[${page.join(',')}]`)});\n`
      tableRows += page.length
    }
    counts.tableCount += 1
    counts.rowCount += tableRows
  }

  yield '\nCOMMIT;\n'
}
