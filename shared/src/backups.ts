/** Backups: every table's data, saved as a file on the server, one row per run. */

/** JSON = one JSON document · SQL = a psql script · DUMP = the same script, gzip-compressed. */
export const BACKUP_FORMATS = ['JSON', 'SQL', 'DUMP'] as const
export type BackupFormat = (typeof BACKUP_FORMATS)[number]

export const BACKUP_STATUSES = ['RUNNING', 'SUCCEEDED', 'FAILED'] as const
export type BackupStatus = (typeof BACKUP_STATUSES)[number]

/**
 * Why a backup ran. MANUAL = someone clicked; the others are automatic:
 * ON_START (data changed in a session that ended without a backup), DAILY (app open for a day),
 * ON_CLOSE (the app was closed), BEFORE_RESTORE (safety copy taken before a restore),
 * BEFORE_RESET (safety copy taken before the clinic data was reset).
 */
export const BACKUP_TRIGGERS = [
  'MANUAL',
  'ON_START',
  'DAILY',
  'ON_CLOSE',
  'BEFORE_RESTORE',
  'BEFORE_RESET',
] as const
export type BackupTrigger = (typeof BACKUP_TRIGGERS)[number]

/** Triggers the desktop shell / jobs may ask for (`POST /backups/auto`). */
export const AUTO_BACKUP_TRIGGERS = ['ON_START', 'DAILY', 'ON_CLOSE'] as const
export type AutoBackupTrigger = (typeof AUTO_BACKUP_TRIGGERS)[number]

/** File extension of each format (the download keeps it). */
export const BACKUP_FILE_EXTENSIONS: Record<BackupFormat, string> = {
  JSON: '.json',
  SQL: '.sql',
  DUMP: '.sql.gz',
}

export type Backup = {
  id: string
  format: BackupFormat
  status: BackupStatus
  trigger: BackupTrigger
  fileName: string
  /** Folder the file was written to. */
  directory: string
  /** The chosen folder was unavailable, so a fallback folder was used. */
  usedFallback: boolean
  sizeBytes: number | null
  /** SHA-256 of the file, hex. */
  checksum: string | null
  tableCount: number | null
  rowCount: number | null
  /** Last applied migration when the snapshot was taken. */
  schemaVersion: string | null
  error: string | null
  startedAt: string
  finishedAt: string | null
  createdBy: { id: string; email: string } | null
  /** The file is still on disk (it can be downloaded or restored). */
  fileAvailable: boolean
}

export type BackupStats = {
  total: number
  succeeded: number
  failed: number
  lastSuccessAt: string | null
  /** Bytes used by successful backups. */
  totalSizeBytes: number
}

/** `DELETE /backups/:id`: the record is gone; `fileLeftIn` = folder still holding the file. */
export type DeleteBackupResult = {
  /** The file's folder couldn't be reached (drive not connected): the file is still there. */
  fileLeftIn: string | null
}

/**
 * `POST /backups/:id/download-link`: a single-use link, valid for a minute, that the browser opens
 * directly — the file streams to disk instead of being loaded into the page's memory.
 */
export type BackupDownloadLink = {
  /** Path under the API base, e.g. `/backups/<id>/file?token=…`. */
  path: string
  expiresAt: string
}

export type RestoreResult = {
  /** The restored backup. */
  backupId: string
  /** Safety copy of the data as it was just before the restore. */
  safetyBackup: Backup
  tableCount: number
  rowCount: number
}

/**
 * `POST /backups/reset`: empties the clinic data, keeping only the signed-in admin's account,
 * the backup history and files, and the app settings. Needs the admin's password again.
 */
export type ResetDataInput = {
  password: string
  /** Keep the price list (work categories) so the clinic doesn't have to type it again. */
  keepPriceList: boolean
}

export type ResetDataResult = {
  /** Safety copy of the data as it was just before the reset (restore it to undo). */
  safetyBackup: Backup
  /** Tables emptied, rows deleted (accounts excluded). */
  tableCount: number
  rowCount: number
  /** Other sign-in accounts deleted. */
  usersRemoved: number
}

/** Can the app write there right now? NOT_SET = no folder chosen. */
export const FOLDER_STATES = ['OK', 'MISSING', 'NOT_WRITABLE', 'NOT_SET'] as const
export type FolderState = (typeof FOLDER_STATES)[number]

/** Limits of "how many automatic backups to keep". */
export const KEEP_AUTOMATIC_MIN = 3
export const KEEP_AUTOMATIC_MAX = 365

/** What the clinic chooses (`PUT /backup-settings`). */
export type BackupSettingsInput = {
  /** Absolute folder for new backups (a USB drive, a synced folder…). null = app's own folder. */
  folder: string | null
  /** Used when `folder` is unavailable. null = app's own folder. */
  fallbackFolder: string | null
  /** Back up on its own (at start, daily, on close) when clinic data changed. */
  autoEnabled: boolean
  /** Automatic backups kept; older ones are deleted. Manual backups are never deleted. */
  keepAutomatic: number
  autoFormat: BackupFormat
}

export type BackupSettings = BackupSettingsInput & {
  /** The app's own folder — the last resort, always used when nothing else is available. */
  defaultFolder: string
  folderState: FolderState
  fallbackFolderState: FolderState
  /** false on a server deployment: folders can only be chosen in the desktop app. */
  canEdit: boolean
  /** When these settings were last saved (null = never: the defaults). */
  updatedAt: string | null
  /** Start of the newest successful backup — shown to the clinic too, not only in the portal. */
  lastSuccessAt: string | null
}

/** No successful backup for this long: warn (clinic Settings and the portal). */
export const BACKUP_STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000
