/**
 * Integration: real PostgreSQL binaries (from @embedded-postgres/<platform>) driven through
 * LocalPostgres, plus the startup migration runner. Skipped when the binaries for this
 * platform are not installed.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { applyMigrations } from '../src/migrate.js'
import { pickPort } from '../src/ports.js'
import { LocalPostgres } from '../src/postgres.js'

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const platformPackage = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[
  process.platform as 'win32' | 'darwin' | 'linux'
]
const binDir = path.join(
  desktopDir,
  'node_modules',
  '@embedded-postgres',
  `${platformPackage}-${process.arch}`,
  'native',
)
const hasBinaries = fs.existsSync(binDir)

const USER = 'postgres'
// Characters that must survive URL encoding in the connection string.
const PASSWORD = 'p@ss:w/rd#?%'

describe.skipIf(!hasBinaries)('LocalPostgres + applyMigrations', () => {
  let root: string
  let port: number
  let server: LocalPostgres

  const url = (database: string) =>
    `postgresql://${USER}:${encodeURIComponent(PASSWORD)}@127.0.0.1:${port}/${database}`

  async function query<T extends pg.QueryResultRow>(database: string, sql: string) {
    const client = new pg.Client({ connectionString: url(database) })
    await client.connect()
    try {
      return (await client.query<T>(sql)).rows
    } finally {
      await client.end()
    }
  }

  async function createDatabase(name: string) {
    await query('postgres', `CREATE DATABASE "${name}"`)
    return url(name)
  }

  function writeMigrations(migrations: Record<string, string>) {
    const dir = fs.mkdtempSync(path.join(root, 'migrations-'))
    for (const [name, sql] of Object.entries(migrations)) {
      fs.mkdirSync(path.join(dir, name))
      fs.writeFileSync(path.join(dir, name, 'migration.sql'), sql)
    }
    return dir
  }

  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-pg-'))
    port = await pickPort(0)
    server = new LocalPostgres({
      binDir,
      dataDir: path.join(root, 'database'),
      logFile: path.join(root, 'postgres.log'),
      port,
      user: USER,
      password: PASSWORD,
      database: 'app',
    })
    await server.initialise()
    await server.start()
  })

  afterAll(async () => {
    try {
      await server?.stop()
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  describe('LocalPostgres', () => {
    it('initialises a UTF-8 cluster with password auth', async () => {
      expect(server.isInitialised()).toBe(true)

      const [row] = await query<{ encoding: string }>(
        'postgres',
        "SELECT pg_encoding_to_char(encoding) AS encoding FROM pg_database WHERE datname = 'postgres'",
      )
      expect(row.encoding).toBe('UTF8')
    })

    it('rejects a wrong password', async () => {
      const client = new pg.Client({
        host: '127.0.0.1',
        port,
        user: USER,
        password: 'wrong',
        database: 'postgres',
      })
      await expect(client.connect()).rejects.toThrow(/password authentication failed/)
    })

    it('creates the app database once (ensureDatabase is idempotent)', async () => {
      await server.ensureDatabase()
      await server.ensureDatabase()

      const rows = await query('postgres', "SELECT 1 FROM pg_database WHERE datname = 'app'")
      expect(rows).toHaveLength(1)
      expect(server.connectionString).toBe(url('app'))
    })

    it('keeps data across a clean stop and start', async () => {
      await query('app', 'CREATE TABLE persisted (value text); INSERT INTO persisted VALUES (1)')

      await server.stop()
      await server.start()

      expect(await query('app', 'SELECT value FROM persisted')).toEqual([{ value: '1' }])
      const log = fs.readFileSync(path.join(root, 'postgres.log'), 'utf8')
      expect(log).toContain('database system is shut down')
    })

    it('creates a least-privilege app role: data access only, no DDL, migrations read-only', async () => {
      await server.ensureDatabase()
      await query(
        'app',
        `CREATE TABLE IF NOT EXISTS app_data (id serial PRIMARY KEY, value text);
         CREATE TABLE IF NOT EXISTS "_prisma_migrations" (id text)`,
      )
      await server.ensureAppRole('app_user', 'first-pw')
      // Idempotent, and re-syncs a changed password.
      await server.ensureAppRole('app_user', 'second-pw')

      const client = new pg.Client({
        connectionString: server.connectionStringAs('app_user', 'second-pw'),
      })
      await client.connect()
      try {
        await client.query("INSERT INTO app_data (value) VALUES ('x')")
        const { rows } = await client.query('SELECT value FROM app_data')
        expect(rows).toEqual([{ value: 'x' }])
        await client.query('UPDATE app_data SET value = $1', ['y'])
        await client.query('DELETE FROM app_data')

        await expect(client.query('CREATE TABLE sneaky (id int)')).rejects.toThrow(
          /permission denied/,
        )
        await expect(client.query('DROP TABLE app_data')).rejects.toThrow(/must be owner/)
        // Migration bookkeeping: readable (backups record the schema version), never writable.
        await client.query('SELECT * FROM "_prisma_migrations"')
        await expect(
          client.query(`INSERT INTO "_prisma_migrations" (id) VALUES ('x')`),
        ).rejects.toThrow(/permission denied/)
        await expect(client.query('DELETE FROM "_prisma_migrations"')).rejects.toThrow(
          /permission denied/,
        )
        await expect(client.query("COPY app_data FROM PROGRAM 'echo 1'")).rejects.toThrow(
          /permission denied|must be superuser/,
        )
      } finally {
        await client.end()
      }

      const stale = new pg.Client({
        connectionString: server.connectionStringAs('app_user', 'first-pw'),
      })
      await expect(stale.connect()).rejects.toThrow(/password authentication failed/)
    })

    it('recovers when a previous session left the server running', async () => {
      // start() while already running = app crashed without stopping Postgres.
      await server.start()

      expect(await query('app', 'SELECT 1 AS ok')).toEqual([{ ok: 1 }])
    })
  })

  describe('applyMigrations', () => {
    it('applies migrations in name order and records Prisma-compatible rows', async () => {
      const db = await createDatabase('migrate_order')
      const first = 'CREATE TABLE a (id int);'
      const dir = writeMigrations({
        '20260102000000_second': 'ALTER TABLE a ADD COLUMN name text;',
        '20260101000000_first': first,
      })
      const logs: string[] = []

      await applyMigrations(db, dir, (message) => logs.push(message))

      expect(logs).toEqual([
        'applying migration 20260101000000_first',
        'applying migration 20260102000000_second',
      ])
      const rows = await query<{ migration_name: string; checksum: string }>(
        'migrate_order',
        'SELECT migration_name, checksum FROM "_prisma_migrations" ORDER BY migration_name',
      )
      expect(rows.map((row) => row.migration_name)).toEqual([
        '20260101000000_first',
        '20260102000000_second',
      ])
      expect(rows[0].checksum).toBe(createHash('sha256').update(first).digest('hex'))
    })

    it('skips migrations that are already applied', async () => {
      const db = await createDatabase('migrate_rerun')
      const dir = writeMigrations({ '20260101000000_init': 'CREATE TABLE b (id int);' })
      await applyMigrations(db, dir, () => {})
      const logs: string[] = []

      await applyMigrations(db, dir, (message) => logs.push(message))

      expect(logs).toEqual([])
    })

    it('warns (and does not re-run) when an applied migration was edited', async () => {
      const db = await createDatabase('migrate_edited')
      const dir = writeMigrations({ '20260101000000_init': 'CREATE TABLE c (id int);' })
      await applyMigrations(db, dir, () => {})
      fs.writeFileSync(
        path.join(dir, '20260101000000_init', 'migration.sql'),
        'CREATE TABLE c (id int, extra text);',
      )
      const logs: string[] = []

      await applyMigrations(db, dir, (message) => logs.push(message))

      expect(logs).toEqual([
        'warning: migration 20260101000000_init was modified after it was applied',
      ])
    })

    it('rolls back a failing migration and keeps the earlier ones', async () => {
      const db = await createDatabase('migrate_failure')
      const dir = writeMigrations({
        '20260101000000_ok': 'CREATE TABLE ok_table (id int);',
        '20260102000000_broken': 'CREATE TABLE half_done (id int); SELECT * FROM missing_table;',
      })

      await expect(applyMigrations(db, dir, () => {})).rejects.toThrow(
        /Migration 20260102000000_broken failed/,
      )

      const tables = await query<{ tablename: string }>(
        'migrate_failure',
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
      )
      expect(tables.map((t) => t.tablename)).toEqual(['_prisma_migrations', 'ok_table'])
      const rows = await query<{ migration_name: string }>(
        'migrate_failure',
        'SELECT migration_name FROM "_prisma_migrations"',
      )
      expect(rows.map((row) => row.migration_name)).toEqual(['20260101000000_ok'])
    })

    it('refuses to start when Prisma recorded an unfinished migration', async () => {
      const db = await createDatabase('migrate_unfinished')
      const dir = writeMigrations({ '20260101000000_init': 'CREATE TABLE d (id int);' })
      await applyMigrations(db, dir, () => {})
      await query(
        'migrate_unfinished',
        `INSERT INTO "_prisma_migrations" (id, checksum, migration_name)
         VALUES ('00000000-0000-0000-0000-000000000000', 'x', '20260102000000_crashed')`,
      )

      await expect(applyMigrations(db, dir, () => {})).rejects.toThrow(
        /"20260102000000_crashed" previously failed/,
      )
    })

    it('refuses a database migrated by a newer app version', async () => {
      const db = await createDatabase('migrate_newer')
      const newer = writeMigrations({
        '20260101000000_init': 'CREATE TABLE e (id int);',
        '20260102000000_newer': 'ALTER TABLE e ADD COLUMN name text;',
      })
      await applyMigrations(db, newer, () => {})
      const older = writeMigrations({ '20260101000000_init': 'CREATE TABLE e (id int);' })

      await expect(applyMigrations(db, older, () => {})).rejects.toThrow(
        /updated by a newer version of the app \(unknown migration "20260102000000_newer"\)/,
      )
    })

    it('applies the real backend migrations', async () => {
      const db = await createDatabase('migrate_backend')
      const dir = path.join(desktopDir, '..', 'backend', 'prisma', 'migrations')

      await applyMigrations(db, dir, () => {})

      const tables = await query<{ tablename: string }>(
        'migrate_backend',
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
      )
      expect(tables.map((t) => t.tablename)).toEqual(expect.arrayContaining(['users', 'profiles']))
    })
  })
})
