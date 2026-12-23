import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'

/**
 * Applies `backend/prisma/migrations/*` at startup — the desktop equivalent of
 * `prisma migrate deploy`, without shipping the Prisma CLI / schema engine.
 *
 * Uses Prisma's own `_prisma_migrations` table and checksum (sha256 of migration.sql), so the
 * database stays compatible with the Prisma CLI if a developer points it at the same DB.
 * Each migration runs in a transaction: a failure leaves the DB on the previous version.
 */
export async function applyMigrations(
  connectionString: string,
  migrationsDir: string,
  log: (message: string) => void,
): Promise<void> {
  const names = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()

  const client = new pg.Client({ connectionString })
  await client.connect()

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
        "id"                  VARCHAR(36) PRIMARY KEY NOT NULL,
        "checksum"            VARCHAR(64) NOT NULL,
        "finished_at"         TIMESTAMPTZ,
        "migration_name"      VARCHAR(255) NOT NULL,
        "logs"                TEXT,
        "rolled_back_at"      TIMESTAMPTZ,
        "started_at"          TIMESTAMPTZ NOT NULL DEFAULT now(),
        "applied_steps_count" INTEGER NOT NULL DEFAULT 0
      )`)

    const { rows } = await client.query<{
      migration_name: string
      checksum: string
      finished_at: Date | null
      rolled_back_at: Date | null
    }>('SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations"')

    const failed = rows.find((row) => !row.finished_at && !row.rolled_back_at)
    if (failed) {
      throw new Error(`Migration "${failed.migration_name}" previously failed — manual fix needed`)
    }

    const applied = new Map(
      rows.filter((row) => row.finished_at).map((row) => [row.migration_name, row.checksum]),
    )

    // A migration this app doesn't ship was applied by a newer app version: the schema is
    // ahead of this code, which must not run against it (no downgrades).
    const unknown = [...applied.keys()].filter((name) => !names.includes(name))
    if (unknown.length) {
      throw new Error(
        'The database was updated by a newer version of the app ' +
          `(unknown migration "${unknown.sort().at(-1)}"). Install the newest version.`,
      )
    }

    for (const name of names) {
      const sql = fs.readFileSync(path.join(migrationsDir, name, 'migration.sql'), 'utf8')
      const checksum = createHash('sha256').update(sql).digest('hex')

      if (applied.has(name)) {
        if (applied.get(name) !== checksum) {
          log(`warning: migration ${name} was modified after it was applied`)
        }
        continue
      }

      log(`applying migration ${name}`)
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query(
          `INSERT INTO "_prisma_migrations"
             (id, checksum, migration_name, started_at, finished_at, applied_steps_count)
           VALUES ($1, $2, $3, now(), now(), 1)`,
          [randomUUID(), checksum, name],
        )
        await client.query('COMMIT')
      } catch (error) {
        await client.query('ROLLBACK')
        throw new Error(`Migration ${name} failed: ${(error as Error).message}`, { cause: error })
      }
    }
  } finally {
    await client.end()
  }
}
