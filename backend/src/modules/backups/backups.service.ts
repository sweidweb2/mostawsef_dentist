import { randomBytes } from 'node:crypto'
import type { Readable, Writable } from 'node:stream'

import { toPage } from '../../../../shared/src/page.js'
import {
  AppError,
  conflict,
  forbidden,
  notFound,
  serviceUnavailable,
  unauthorized,
} from '../../errors/app-error.js'
import { ErrorCodes } from '../../errors/error-codes.js'
import { describeError } from '../../errors/error-sanitize.js'
import { getLogger } from '../../logging/index.js'
import { ActivityActions, type ActivityLogger } from '../activity-logs/index.js'
import { createDownloadLinks } from './backups.download-links.js'
import {
  buildFileName,
  closeStream,
  CONTENT_TYPES,
  discardFile,
  hashWhileReading,
  writeBackupFile,
} from './backups.file.js'
import { MIGRATIONS_TABLE } from './backups.format.js'
import { decideAutoBackup } from './backups.policy.js'
import type { BackupRecord, BackupsRepository } from './backups.repository.js'
import { readBackupEntries, type RestoreEntry } from './backups.restore-reader.js'
import {
  type BackupSettingsBody,
  type ListBackupsQuery,
  parseStoredSettings,
  type ResetDataBody,
} from './backups.schema.js'
import type { BackupStorage } from './backups.storage.js'
import {
  type AutoBackupTrigger,
  type BackupDownloadLink,
  type BackupDto,
  type BackupFormat,
  type BackupSettings,
  type BackupSettingsInput,
  type BackupStats,
  type BackupTrigger,
  type DeleteBackupResult,
  type FolderState,
  type Paginated,
  type ResetDataResult,
  type RestoreResult,
} from './backups.types.js'

export type BackupDownload = {
  fileName: string
  contentType: string
  size: number
  stream: Readable
}

export type AutoBackupOutcome =
  { status: 'CREATED'; backup: BackupDto } | { status: 'SKIPPED'; reason: string }

export type BackupsService = {
  list: (query: ListBackupsQuery) => Promise<Paginated<BackupDto>>
  stats: () => Promise<BackupStats>
  /** Takes a backup now. Throws (after recording the FAILED row) when it fails. */
  create: (format: BackupFormat, actorId: string | null) => Promise<BackupDto>
  /** Takes a new backup with the same format as an earlier one. */
  rerun: (id: string, actorId: string | null) => Promise<BackupDto>
  /**
   * Takes an automatic backup when the rules say so (see backups.policy), then prunes.
   * `force`: even when nothing changed (an update is about to install).
   */
  runAutomatic: (
    trigger: AutoBackupTrigger,
    options?: { force?: boolean },
  ) => Promise<AutoBackupOutcome>
  /** Replaces the clinic data with a backup's, after a safety backup of the current data. */
  restore: (id: string, actorId: string | null) => Promise<RestoreResult>
  /**
   * Empties the clinic data, keeping only the admin's own account, the backup history and the
   * settings (and the price list when asked), after checking their password and taking a safety
   * backup. Clinic writes are refused meanwhile, as during a restore.
   */
  resetData: (actorId: string | null, input: ResetDataBody) => Promise<ResetDataResult>
  /** True from the safety backup until a restore/reset ends: clinic writes are refused meanwhile. */
  isRestoring: () => boolean
  /** Marks rows left RUNNING by an app that stopped mid-backup (call once at start-up). */
  failInterrupted: () => Promise<number>
  openDownload: (id: string) => Promise<BackupDownload>
  /** A single-use link (one minute) the browser opens directly: the file streams to disk. */
  createDownloadLink: (id: string) => Promise<BackupDownloadLink>
  /** Opens the file of a download link; the token is spent. */
  openDownloadByToken: (id: string, token: string) => Promise<BackupDownload>
  remove: (id: string) => Promise<DeleteBackupResult>
  getSettings: () => Promise<BackupSettings>
  updateSettings: (input: BackupSettingsBody) => Promise<BackupSettings>
}

export type BackupsServiceDeps = {
  repository: BackupsRepository
  /** null = no backup folder configured: history still lists, new backups are refused. */
  storage: BackupStorage | null
  appName: string
  /** Folders may be chosen from the public clinic Settings (desktop / development only). */
  settingsEditable: boolean
  activity?: ActivityLogger
  /** Clinic data changes since a date (activity engine). Absent = always "changed". */
  countChangesSince?: (since: Date) => Promise<number>
  /** Whether `password` is this active account's (auth module). Absent = every reset is refused. */
  checkPassword?: (userId: string, password: string) => Promise<boolean>
  /** Reports an unexpected failure that is answered with a 4xx (System errors page). */
  reportError?: (error: unknown, meta: Record<string, string>) => Promise<void>
  /** Injectable clock (tests). */
  now?: () => Date
}

export { DOWNLOAD_LINK_TTL_MS } from './backups.download-links.js'
export { buildFileName } from './backups.file.js'

/**
 * Tables a restore leaves as they are: the schema history, the backup history and settings
 * (where the files are), the audit logs, and the sign-in accounts (a restore brings back clinic
 * data, never old passwords or deleted accounts).
 */
export const RESTORE_KEEPS_TABLES: ReadonlySet<string> = new Set([
  '_prisma_migrations',
  'backups',
  'app_settings',
  'activity_logs',
  'error_logs',
  'users',
  'profiles',
  'refresh_tokens',
])

/**
 * Tables a backup file leaves out: everything a restore keeps, except the schema history (it
 * tells which app version the data fits). So a file — often on a USB drive or a synced folder —
 * never carries password or recovery-code hashes, sessions or audit logs, which no restore uses.
 */
export const BACKUP_SKIPS_TABLES: ReadonlySet<string> = new Set(
  [...RESTORE_KEEPS_TABLES].filter((name) => name !== MIGRATIONS_TABLE),
)

/**
 * Tables a reset leaves as they are: the schema history, the backup history and settings (so
 * the clinic's backups stay listed and restorable), and the accounts — from which every account
 * but the admin's is then deleted. Everything else, logs included, is emptied.
 */
export const RESET_KEEPS_TABLES: ReadonlySet<string> = new Set([
  '_prisma_migrations',
  'backups',
  'app_settings',
  'users',
  'profiles',
  'refresh_tokens',
])

/** Also kept when the admin chooses to keep the price list. */
export const PRICE_LIST_TABLE = 'work_categories'

/** The safety copy before a restore is always the compact, complete format. */
const SAFETY_FORMAT: BackupFormat = 'DUMP'

const INTERRUPTED = 'Interrupted: the app stopped before the backup finished'
const MAX_REASON_LENGTH = 300

const backupNotFound = () => notFound('Backup not found', 'BACKUP_NOT_FOUND')

const backupsDisabled = () =>
  serviceUnavailable(
    'BACKUPS_DISABLED',
    'Backups are not available on this server (no backup folder is configured)',
  )

const fileMissing = () =>
  notFound(
    'The backup file is no longer in its folder (deleted, moved, or the drive is not connected)',
    'BACKUP_FILE_MISSING',
  )

/** `checkFolder`, asked once per folder (for one request or job run: folders come and go). */
function folderChecks(disk: BackupStorage): (dir: string) => Promise<FolderState> {
  const states = new Map<string, Promise<FolderState>>()
  return (dir) => {
    let state = states.get(dir)
    if (!state) {
      state = disk.checkFolder(dir)
      states.set(dir, state)
    }
    return state
  }
}

const fileChanged = () =>
  new AppError(
    'BACKUP_FILE_CHANGED',
    'This backup file has changed since it was made (damaged or replaced), so it cannot be ' +
      'restored. Nothing was changed: the data is as it was.',
    422,
  )

/**
 * The restore's entries, then a check that the file read to its end matches the checksum stored
 * when it was written (none stored: nothing to compare). Throwing here rolls the restore back.
 */
async function* verifiedEntries(
  entries: AsyncIterable<RestoreEntry>,
  digest: () => string,
  checksum: string | null,
): AsyncGenerator<RestoreEntry> {
  yield* entries
  if (checksum && digest() !== checksum) throw fileChanged()
}

function failureReason(error: unknown): string {
  const safe = describeError(error)
  const reason = error instanceof AppError ? safe.message : `${safe.name}: ${safe.message}`
  return reason.slice(0, MAX_REASON_LENGTH)
}

export function createBackupsService(deps: BackupsServiceDeps): BackupsService {
  const { repository, storage, appName, settingsEditable, activity } = deps
  const now = deps.now ?? (() => new Date())
  /** One backup or restore at a time (the API is a single process). */
  let busy = false
  /** A restore is replacing the data (safety backup included). */
  let restoring = false
  const downloadLinks = createDownloadLinks(now)

  const dirOf = (row: Pick<BackupRecord, 'directory'>) => row.directory ?? storage?.defaultDir ?? ''

  function toDto(row: BackupRecord, fileAvailable: boolean): BackupDto {
    return {
      id: row.id,
      format: row.format,
      status: row.status,
      trigger: row.trigger,
      fileName: row.fileName,
      directory: dirOf(row),
      usedFallback: row.usedFallback,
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

  async function requireRow(id: string): Promise<BackupRecord> {
    const row = await repository.findById(id)
    if (!row) throw backupNotFound()
    return row
  }

  async function readSettings(): Promise<BackupSettingsInput> {
    return parseStoredSettings((await repository.readSettings())?.value)
  }

  /** Runs `work` holding the single backup/restore slot; refuses when it is taken. */
  async function exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (busy) throw conflict('A backup or restore is already running', 'BACKUP_IN_PROGRESS')
    busy = true
    try {
      return await work()
    } finally {
      busy = false
    }
  }

  /**
   * Where a new file goes: the chosen folder; when it is unavailable (drive unplugged, folder
   * deleted, no permission) the fallback folder; else the app's own folder, which always works.
   * `directory` null = the app's own folder.
   */
  async function resolveTarget(
    settings: BackupSettingsInput,
    disk: BackupStorage,
  ): Promise<{ dir: string; directory: string | null; usedFallback: boolean }> {
    if (!settings.folder) return { dir: disk.defaultDir, directory: null, usedFallback: false }
    if ((await disk.checkFolder(settings.folder)) === 'OK') {
      return { dir: settings.folder, directory: settings.folder, usedFallback: false }
    }
    if (settings.fallbackFolder && (await disk.checkFolder(settings.fallbackFolder)) === 'OK') {
      return {
        dir: settings.fallbackFolder,
        directory: settings.fallbackFolder,
        usedFallback: true,
      }
    }
    return { dir: disk.defaultDir, directory: null, usedFallback: true }
  }

  /** Writes one backup. The caller holds the slot (`exclusive`). */
  async function takeBackup(options: {
    format: BackupFormat
    trigger: BackupTrigger
    actorId: string | null
    sourceId?: string
  }): Promise<BackupDto> {
    if (!storage) throw backupsDisabled()
    const { format, trigger, actorId, sourceId } = options
    // Nothing runs in this process, so a RUNNING row is left from a stopped app.
    await repository.failRunning(INTERRUPTED)

    const target = await resolveTarget(await readSettings(), storage)
    const createdAt = now()
    const fileName = buildFileName(format, createdAt, randomBytes(3).toString('hex'))
    const row = await repository.create({
      format,
      trigger,
      fileName,
      directory: target.directory,
      usedFallback: target.usedFallback,
      createdById: actorId,
    })

    let output: Writable | undefined
    try {
      output = await storage.openWrite(target.dir, fileName)
      const file = output
      let schemaVersion: string | null = null
      const written = await repository.snapshot((reader) => {
        schemaVersion = reader.schemaVersion
        return writeBackupFile(reader, format, file, { createdAt, appName })
      }, BACKUP_SKIPS_TABLES)
      const done = await repository.markSucceeded(row.id, { ...written, schemaVersion })
      await activity?.record({
        action: ActivityActions.BACKUP_CREATE,
        entity: 'backup',
        entityId: row.id,
        meta: {
          format,
          trigger,
          tables: written.tableCount,
          rows: written.rowCount,
          bytes: written.sizeBytes,
          usedFallback: target.usedFallback,
          ...(sourceId ? { sourceId } : {}),
        },
      })
      return toDto(done, true)
    } catch (error) {
      await closeStream(output)
      await discardFile(storage, target.dir, fileName)
      await repository.markFailed(row.id, failureReason(error))
      await activity?.record({
        action: ActivityActions.BACKUP_CREATE,
        entity: 'backup',
        entityId: row.id,
        outcome: 'FAILURE',
        meta: { format, trigger, reason: describeError(error).name },
      })
      // The caller decides how to report it (HTTP error middleware, or the job).
      throw error
    }
  }

  /**
   * Keeps the newest `keep` successful automatic backups (at start / daily / on close) and
   * deletes older ones. Only successes count, so a run of failures can't push good backups out;
   * failed runs (no file) are trimmed to the same number separately. Never touched: manual
   * backups and the safety copies taken before a restore. A file on a folder that is unavailable
   * right now is left for a later run, with its row.
   */
  async function pruneAutomatic(keep: number): Promise<number> {
    if (!storage) return 0
    let removed = 0
    const checkFolder = folderChecks(storage)
    for (const row of await repository.findAutomaticBeyond(keep, 'SUCCEEDED')) {
      const dir = dirOf(row)
      if ((await checkFolder(dir)) !== 'OK') continue
      await storage.remove(dir, row.fileName)
      await repository.delete(row.id)
      removed += 1
    }
    const failed = await repository.findAutomaticBeyond(keep, 'FAILED')
    for (const row of failed) await repository.delete(row.id)
    if (removed > 0 || failed.length > 0) {
      await activity?.record({
        action: ActivityActions.BACKUP_PRUNE,
        entity: 'backup',
        meta: { removed, failedRemoved: failed.length, keep },
      })
    }
    return removed
  }

  async function openFile(id: string): Promise<BackupDownload> {
    if (!storage) throw backupsDisabled()
    const row = await requireRow(id)
    if (row.status !== 'SUCCEEDED') {
      throw conflict('This backup has no file to download', 'BACKUP_NOT_READY')
    }
    const file = await storage.openRead(dirOf(row), row.fileName)
    if (!file) throw fileMissing()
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
  }

  async function folderState(dir: string | null): Promise<FolderState> {
    if (!dir) return 'NOT_SET'
    return storage ? storage.checkFolder(dir) : 'MISSING'
  }

  async function settingsDto(): Promise<BackupSettings> {
    const stored = await repository.readSettings()
    const settings = parseStoredSettings(stored?.value)
    return {
      ...settings,
      defaultFolder: storage?.defaultDir ?? '',
      folderState: await folderState(settings.folder),
      fallbackFolderState: await folderState(settings.fallbackFolder),
      canEdit: settingsEditable && storage !== null,
      updatedAt: stored?.updatedAt.toISOString() ?? null,
      lastSuccessAt: (await repository.lastSuccessAt())?.toISOString() ?? null,
    }
  }

  return {
    async list(query) {
      const { items, total } = await repository.findPage(query)
      // Each folder is checked once: a file in a folder that can't be reached (drive unplugged,
      // network share offline) is not looked for, so the page never waits on it row by row.
      const checkFolder = storage ? folderChecks(storage) : null
      const available = await Promise.all(
        items.map(async (row) => {
          if (!storage || !checkFolder || row.status !== 'SUCCEEDED') return false
          const dir = dirOf(row)
          if ((await checkFolder(dir)) === 'MISSING') return false
          return storage.exists(dir, row.fileName)
        }),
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

    create: (format, actorId) =>
      exclusive(() => takeBackup({ format, trigger: 'MANUAL', actorId })),

    async rerun(id, actorId) {
      const source = await requireRow(id)
      return exclusive(() =>
        takeBackup({ format: source.format, trigger: 'MANUAL', actorId, sourceId: source.id }),
      )
    },

    async runAutomatic(trigger, options = {}) {
      if (!storage) return { status: 'SKIPPED', reason: 'backups-disabled' }
      const settings = await readSettings()
      if (!settings.autoEnabled) return { status: 'SKIPPED', reason: 'turned-off' }
      if (busy) return { status: 'SKIPPED', reason: 'busy' }

      if (!options.force) {
        const lastSuccessAt = await repository.lastSuccessAt()
        const changesSince =
          lastSuccessAt && deps.countChangesSince ? await deps.countChangesSince(lastSuccessAt) : 1
        const decision = decideAutoBackup({ trigger, lastSuccessAt, changesSince, now: now() })
        if (!decision.run) return { status: 'SKIPPED', reason: decision.reason }
      }

      const backup = await exclusive(() =>
        takeBackup({ format: settings.autoFormat, trigger, actorId: null }),
      )
      await pruneAutomatic(settings.keepAutomatic)
      return { status: 'CREATED', backup }
    },

    async restore(id, actorId) {
      if (!storage) throw backupsDisabled()
      const row = await requireRow(id)
      if (row.status !== 'SUCCEEDED') {
        throw conflict('Only a finished backup can be restored', 'BACKUP_NOT_READY')
      }
      if (!(await storage.exists(dirOf(row), row.fileName))) throw fileMissing()
      const current = await repository.currentSchemaVersion()
      if (row.schemaVersion && current && row.schemaVersion > current) {
        throw conflict(
          'This backup was made by a newer version of the app. Update the app first.',
          'BACKUP_FROM_NEWER_VERSION',
        )
      }

      return exclusive(async () => {
        // From here until the end, clinic writes are refused (see the write guard): a change
        // made now would be in neither the safety backup nor the restored data.
        restoring = true
        try {
          return await restoreLocked(row, actorId)
        } finally {
          restoring = false
        }
      })
    },

    async resetData(actorId, input) {
      if (!actorId) throw unauthorized()
      if (!storage) throw backupsDisabled()
      const passwordOk = deps.checkPassword
        ? await deps.checkPassword(actorId, input.password)
        : false
      if (!passwordOk) {
        await activity?.record({
          action: ActivityActions.DATA_RESET,
          outcome: 'FAILURE',
          meta: { reason: 'wrong-password' },
        })
        throw forbidden('The password is not correct', ErrorCodes.WRONG_PASSWORD)
      }
      return exclusive(async () => {
        restoring = true
        try {
          return await resetLocked(actorId, input.keepPriceList)
        } finally {
          restoring = false
        }
      })
    },

    isRestoring: () => restoring,

    async failInterrupted() {
      if (busy) return 0
      return repository.failRunning(INTERRUPTED)
    },

    openDownload: openFile,

    async createDownloadLink(id) {
      if (!storage) throw backupsDisabled()
      const row = await requireRow(id)
      if (row.status !== 'SUCCEEDED') {
        throw conflict('This backup has no file to download', 'BACKUP_NOT_READY')
      }
      if (!(await storage.exists(dirOf(row), row.fileName))) throw fileMissing()
      const { token, expiresAt } = downloadLinks.issue(row.id)
      return {
        path: `/backups/${encodeURIComponent(row.id)}/file?token=${token}`,
        expiresAt: new Date(expiresAt).toISOString(),
      }
    },

    async openDownloadByToken(id, token) {
      if (!downloadLinks.redeem(id, token)) {
        throw forbidden('This download link has expired. Download again.', 'DOWNLOAD_LINK_EXPIRED')
      }
      return openFile(id)
    },

    async remove(id) {
      const row = await requireRow(id)
      if (row.status === 'RUNNING' && busy) {
        throw conflict('Wait for the backup to finish before deleting it', 'BACKUP_IN_PROGRESS')
      }
      const dir = dirOf(row)
      // A folder that can't be reached (drive not connected): the file stays there — say so.
      const reachable = storage ? (await storage.checkFolder(dir)) === 'OK' : false
      if (storage && reachable) await storage.remove(dir, row.fileName)
      const fileLeftIn = reachable || row.status !== 'SUCCEEDED' ? null : dir
      await repository.delete(row.id)
      await activity?.record({
        action: ActivityActions.BACKUP_DELETE,
        entity: 'backup',
        entityId: row.id,
        meta: { format: row.format, status: row.status, fileLeft: fileLeftIn !== null },
      })
      return { fileLeftIn }
    },

    getSettings: settingsDto,

    async updateSettings(input) {
      if (!storage) throw backupsDisabled()
      if (!settingsEditable) {
        throw forbidden(
          'Backup folders can only be changed in the desktop app',
          'BACKUP_SETTINGS_READ_ONLY',
        )
      }
      for (const dir of [input.folder, input.fallbackFolder]) {
        if (!dir) continue
        try {
          await storage.ensureFolder(dir)
        } catch (error) {
          // A drive that isn't connected yet: saved anyway, its state says "not found" and
          // backups use the next folder until it is back.
          getLogger().info(
            { err: describeError(error).name },
            'backup folder not reachable when saved',
          )
        }
      }
      await repository.saveSettings(input)
      await activity?.record({
        action: ActivityActions.BACKUP_SETTINGS_UPDATE,
        entity: 'backup-settings',
        meta: {
          folderSet: input.folder !== null,
          fallbackSet: input.fallbackFolder !== null,
          autoEnabled: input.autoEnabled,
          keepAutomatic: input.keepAutomatic,
          autoFormat: input.autoFormat,
        },
      })
      await pruneAutomatic(input.keepAutomatic)
      return settingsDto()
    },
  }

  /** The reset itself; the caller holds the slot and the `restoring` flag. */
  async function resetLocked(actorId: string, keepPriceList: boolean): Promise<ResetDataResult> {
    // The data as it is now, so the reset can be undone by restoring it.
    const safetyBackup = await takeBackup({
      format: SAFETY_FORMAT,
      trigger: 'BEFORE_RESET',
      actorId,
    })
    const keep = keepPriceList
      ? new Set([...RESET_KEEPS_TABLES, PRICE_LIST_TABLE])
      : RESET_KEEPS_TABLES
    let result: { tableCount: number; rowCount: number; usersRemoved: number }
    try {
      result = await repository.reset(keep, actorId)
    } catch (error) {
      // Rolled back: nothing changed.
      await deps.reportError?.(error, { job: 'data-reset' })
      throw new AppError(
        'DATA_RESET_FAILED',
        'The data could not be reset. Nothing was changed: the data is as it was.',
        422,
      )
    }
    // The logs were emptied with the rest: this is the first entry of the new log.
    await activity?.record({
      action: ActivityActions.DATA_RESET,
      entity: 'backup',
      entityId: safetyBackup.id,
      meta: { safetyBackupId: safetyBackup.id, keepPriceList, ...result },
    })
    return { safetyBackup, ...result }
  }

  /** The restore itself; the caller holds the slot and the `restoring` flag. */
  async function restoreLocked(row: BackupRecord, actorId: string | null): Promise<RestoreResult> {
    if (!storage) throw backupsDisabled()
    // The data as it is now, so the restore itself can be undone.
    const safetyBackup = await takeBackup({
      format: SAFETY_FORMAT,
      trigger: 'BEFORE_RESTORE',
      actorId,
      sourceId: row.id,
    })
    const file = await storage.openRead(dirOf(row), row.fileName)
    if (!file) throw fileMissing()
    // The bytes restored are the bytes hashed: a file damaged or swapped since it was written
    // fails at its end, inside the restore's transaction, so nothing of it is kept.
    const hashed = hashWhileReading(file.stream)
    let result: { tableCount: number; rowCount: number }
    try {
      result = await repository.restore(
        verifiedEntries(readBackupEntries(row.format, hashed.stream), hashed.digest, row.checksum),
        RESTORE_KEEPS_TABLES,
      )
    } catch (error) {
      if (error instanceof AppError) throw error
      // Rolled back: nothing changed. Usually an old backup whose data no longer fits the
      // current tables — record it for the System errors page, answer with a clear 422.
      await deps.reportError?.(error, { backupId: row.id, job: 'backup-restore' })
      throw new AppError(
        'BACKUP_RESTORE_FAILED',
        'This backup could not be restored. Nothing was changed: the data is as it was.',
        422,
      )
    } finally {
      hashed.stream.destroy()
      file.stream.destroy()
    }
    await activity?.record({
      action: ActivityActions.BACKUP_RESTORE,
      entity: 'backup',
      entityId: row.id,
      meta: {
        safetyBackupId: safetyBackup.id,
        tables: result.tableCount,
        rows: result.rowCount,
      },
    })
    return { backupId: row.id, safetyBackup, ...result }
  }
}
