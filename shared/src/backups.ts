/** SUPER portal · Backups: every table's data, saved as a file on the server, one row per run. */

/** JSON = one JSON document · SQL = a psql script · DUMP = the same script, gzip-compressed. */
export const BACKUP_FORMATS = ['JSON', 'SQL', 'DUMP'] as const
export type BackupFormat = (typeof BACKUP_FORMATS)[number]

export const BACKUP_STATUSES = ['RUNNING', 'SUCCEEDED', 'FAILED'] as const
export type BackupStatus = (typeof BACKUP_STATUSES)[number]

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
  fileName: string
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
  /** The file is still on the server's disk (it can be downloaded). */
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
