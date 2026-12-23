import type { Backup, BackupFormat, BackupStats, BackupStatus } from '@shared/backups'
import type { Page } from '@shared/page'

import { apiDownload, apiRequest } from './api'
import { toQueryString, withId } from './url'

export type { Backup, BackupFormat, BackupStats, BackupStatus } from '@shared/backups'
export { BACKUP_FORMATS } from '@shared/backups'

export type BackupsQuery = {
  page: number
  limit: number
  status?: BackupStatus
  format?: BackupFormat
}

const BASE = '/backups'

export function listBackups(query: BackupsQuery, signal?: AbortSignal): Promise<Page<Backup>> {
  return apiRequest(`${BASE}?${toQueryString(query)}`, { signal })
}

export function getBackupStats(signal?: AbortSignal): Promise<BackupStats> {
  return apiRequest(`${BASE}/stats`, { signal })
}

/** Matches the server's snapshot limit: a big backup must not look failed while it still runs. */
const BACKUP_TIMEOUT_MS = 30 * 60_000

/** Takes a backup now (the request returns once the file is written). */
export function createBackup(format: BackupFormat): Promise<Backup> {
  return apiRequest(BASE, {
    method: 'POST',
    body: JSON.stringify({ format }),
    timeoutMs: BACKUP_TIMEOUT_MS,
  })
}

/** A new backup with the same format as `id`. */
export function rerunBackup(id: string): Promise<Backup> {
  return apiRequest(`${withId(BASE, id)}/rerun`, { method: 'POST', timeoutMs: BACKUP_TIMEOUT_MS })
}

export function deleteBackup(id: string): Promise<void> {
  return apiRequest(withId(BASE, id), { method: 'DELETE' })
}

/** Downloads the backup file and hands it to the browser (or the desktop's save dialog). */
export async function downloadBackup(backup: Pick<Backup, 'id' | 'fileName'>): Promise<void> {
  const blob = await apiDownload(`${withId(BASE, backup.id)}/download`)
  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = backup.fileName
    link.rel = 'noopener'
    document.body.append(link)
    link.click()
    link.remove()
  } finally {
    // Give the browser a moment to start the download before freeing the blob.
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
}
