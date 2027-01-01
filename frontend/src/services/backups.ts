import type {
  Backup,
  BackupDownloadLink,
  BackupFormat,
  BackupSettings,
  BackupSettingsInput,
  BackupStats,
  BackupStatus,
  BackupTrigger,
  DeleteBackupResult,
  ResetDataInput,
  ResetDataResult,
  RestoreResult,
} from '@shared/backups'
import type { Page } from '@shared/page'

import { apiRequest, apiUrl } from './api'
import { toQueryString, withId } from './url'

export type {
  Backup,
  BackupFormat,
  BackupSettings,
  BackupSettingsInput,
  BackupStats,
  BackupStatus,
  BackupTrigger,
  DeleteBackupResult,
  FolderState,
  ResetDataInput,
  ResetDataResult,
  RestoreResult,
} from '@shared/backups'
export {
  BACKUP_FORMATS,
  BACKUP_STALE_AFTER_MS,
  KEEP_AUTOMATIC_MAX,
  KEEP_AUTOMATIC_MIN,
} from '@shared/backups'

export type BackupsQuery = {
  page: number
  limit: number
  status?: BackupStatus
  format?: BackupFormat
  trigger?: BackupTrigger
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

/**
 * Replaces the clinic data with this backup's. The server first saves a safety backup of the
 * current data (returned), so the restore itself can be undone.
 */
export function restoreBackup(id: string): Promise<RestoreResult> {
  return apiRequest(`${withId(BASE, id)}/restore`, {
    method: 'POST',
    body: JSON.stringify({ confirm: true }),
    timeoutMs: BACKUP_TIMEOUT_MS,
  })
}

/**
 * Empties the clinic data, keeping only the signed-in admin's account, the backups and the
 * settings (and the price list when asked). The server first saves a safety backup (returned).
 */
export function resetData(input: ResetDataInput): Promise<ResetDataResult> {
  return apiRequest(`${BASE}/reset`, {
    method: 'POST',
    body: JSON.stringify(input),
    timeoutMs: BACKUP_TIMEOUT_MS,
  })
}

/** Deletes the record and its file; `fileLeftIn` = the folder still holding the file (drive not connected). */
export function deleteBackup(id: string): Promise<DeleteBackupResult> {
  return apiRequest(withId(BASE, id), { method: 'DELETE' })
}

/**
 * Downloads the backup file: asks for a single-use link (one minute), then lets the browser open
 * it, so the file streams straight to disk (the desktop app opens "Save As") instead of being
 * loaded into this page's memory first.
 */
export async function downloadBackup(backup: Pick<Backup, 'id' | 'fileName'>): Promise<void> {
  const link = await apiRequest<BackupDownloadLink>(`${withId(BASE, backup.id)}/download-link`, {
    method: 'POST',
  })
  const anchor = document.createElement('a')
  anchor.href = apiUrl(link.path)
  anchor.download = backup.fileName
  anchor.rel = 'noopener'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
}

/** Where backups go + the automatic rules (clinic Settings; no sign-in, like every clinic screen). */
export function getBackupSettings(signal?: AbortSignal): Promise<BackupSettings> {
  return apiRequest('/backup-settings', { signal })
}

export function saveBackupSettings(input: BackupSettingsInput): Promise<BackupSettings> {
  return apiRequest('/backup-settings', { method: 'PUT', body: JSON.stringify(input) })
}
