import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'

export type LocalPostgresOptions = {
  /** Folder holding `bin/`, `lib/`, `share/` (copied from @embedded-postgres/<platform>). */
  binDir: string
  /** PGDATA — lives in the user's app-data folder and survives app updates. */
  dataDir: string
  /** Server log (pg_ctl --log). Tool output (initdb/pg_ctl) goes to a sibling `*-ctl.log`. */
  logFile: string
  port: number
  user: string
  password: string
  database: string
}

const exe = (name: string) => (process.platform === 'win32' ? `${name}.exe` : name)

function run(command: string, args: string[], logFile: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const log = fs.openSync(logFile, 'a')
    const child = spawn(command, args, {
      stdio: ['ignore', log, log],
      windowsHide: true,
    })
    child.on('error', (error) => {
      fs.closeSync(log)
      reject(error)
    })
    child.on('exit', (code) => {
      fs.closeSync(log)
      if (code === 0) resolve()
      else reject(new Error(`${path.basename(command)} exited with code ${code} (see ${logFile})`))
    })
  })
}

/**
 * A private PostgreSQL server owned by the desktop app.
 *
 * Drives the real binaries through `pg_ctl` (not embedded-postgres' runtime, which force-kills
 * the server on Windows) so shutdown is always clean: `pg_ctl stop -m fast`.
 */
export class LocalPostgres {
  constructor(private readonly options: LocalPostgresOptions) {}

  /**
   * On Windows pg_ctl redirects the server's output into `--log` itself, so that file must not
   * also be held open as pg_ctl's stdout — the tools get their own log.
   */
  private get toolLog() {
    return this.options.logFile.replace(/(\.log)?$/, '-ctl.log')
  }

  private bin(name: string) {
    return path.join(this.options.binDir, 'bin', exe(name))
  }

  /** Superuser connection — migrations and role setup only, never handed to the API. */
  get connectionString(): string {
    const { user, password } = this.options
    return this.connectionStringAs(user, password)
  }

  connectionStringAs(user: string, password: string): string {
    const { port, database } = this.options
    return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@127.0.0.1:${port}/${database}`
  }

  /**
   * Least-privilege login role for the API: data reads/writes only (no DDL, no superuser
   * powers such as `COPY … PROGRAM`). Idempotent — run after every migration pass so tables
   * added by new migrations are granted too; the password is re-synced from settings.
   */
  async ensureAppRole(role: string, rolePassword: string): Promise<void> {
    const { user, password, port, database } = this.options
    const connect = async (db: string) => {
      const client = new pg.Client({ host: '127.0.0.1', port, user, password, database: db })
      await client.connect()
      return client
    }
    const ident = (name: string) => `"${name.replaceAll('"', '""')}"`

    const admin = await connect('postgres')
    try {
      const { rowCount } = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role])
      const verb = rowCount ? 'ALTER' : 'CREATE'
      await admin.query(
        `${verb} ROLE ${ident(role)} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE ` +
          `NOREPLICATION NOBYPASSRLS PASSWORD ${admin.escapeLiteral(rolePassword)}`,
      )
    } finally {
      await admin.end()
    }

    const app = await connect(database)
    try {
      const r = ident(role)
      await app.query(`
        GRANT CONNECT ON DATABASE ${ident(database)} TO ${r};
        GRANT USAGE ON SCHEMA public TO ${r};
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${r};
        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${r};
        ALTER DEFAULT PRIVILEGES IN SCHEMA public
          GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${r};
        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${r};
      `)
      // Migration bookkeeping is the shell's business: the API may only read it (backups stamp
      // the schema version they were taken at, and a restore checks it), never change it.
      const quoted = r.replaceAll("'", "''")
      await app.query(`
        DO $$ BEGIN
          IF to_regclass('public."_prisma_migrations"') IS NOT NULL THEN
            EXECUTE 'REVOKE ALL ON "_prisma_migrations" FROM ${quoted}';
            EXECUTE 'GRANT SELECT ON "_prisma_migrations" TO ${quoted}';
          END IF;
        END $$;
      `)
    } finally {
      await app.end()
    }
  }

  isInitialised(): boolean {
    return fs.existsSync(path.join(this.options.dataDir, 'PG_VERSION'))
  }

  /** One-time `initdb` on first launch. */
  async initialise(): Promise<void> {
    const { dataDir, user, password } = this.options
    fs.mkdirSync(path.dirname(dataDir), { recursive: true })

    const pwFile = path.join(path.dirname(dataDir), `.pwfile-${process.pid}`)
    fs.writeFileSync(pwFile, password, { mode: 0o600 })
    try {
      await run(
        this.bin('initdb'),
        [
          '--pgdata',
          dataDir,
          '--username',
          user,
          '--pwfile',
          pwFile,
          '--auth',
          'scram-sha-256',
          '--encoding',
          'UTF8',
          // Deterministic, OS-independent collation (PG 17+), fine for Arabic + English text.
          '--locale-provider',
          'builtin',
          '--builtin-locale',
          'C.UTF-8',
        ],
        this.toolLog,
      )
    } catch (error) {
      // A half-written cluster would block the next launch — start clean next time.
      fs.rmSync(dataDir, { recursive: true, force: true })
      throw error
    } finally {
      fs.rmSync(pwFile, { force: true })
    }
  }

  private async isRunning(): Promise<boolean> {
    try {
      await run(this.bin('pg_ctl'), ['status', '--pgdata', this.options.dataDir], this.toolLog)
      return true
    } catch {
      return false
    }
  }

  /** A previous session that crashed may have left the server running — stop it cleanly. */
  async stopIfRunning(): Promise<void> {
    if (await this.isRunning()) {
      await this.stop()
    }
  }

  async start(): Promise<void> {
    const { dataDir, port, logFile } = this.options

    await this.stopIfRunning()

    await run(
      this.bin('pg_ctl'),
      [
        'start',
        '--pgdata',
        dataDir,
        '--log',
        logFile,
        '--wait',
        '--timeout',
        '60',
        '-o',
        `-p ${port} -c listen_addresses=127.0.0.1`,
      ],
      this.toolLog,
    )
  }

  async stop(): Promise<void> {
    await run(
      this.bin('pg_ctl'),
      ['stop', '--pgdata', this.options.dataDir, '--mode', 'fast', '--wait', '--timeout', '30'],
      this.toolLog,
    )
  }

  async ensureDatabase(): Promise<void> {
    const { user, password, port, database } = this.options
    const client = new pg.Client({ host: '127.0.0.1', port, user, password, database: 'postgres' })
    await client.connect()
    try {
      const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
        database,
      ])
      if (!rowCount) {
        await client.query(`CREATE DATABASE "${database.replaceAll('"', '""')}"`)
      }
    } finally {
      await client.end()
    }
  }
}
