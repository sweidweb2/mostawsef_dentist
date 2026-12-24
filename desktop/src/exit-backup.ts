/**
 * "Back up when the app closes": the main process asks the local API for an automatic backup
 * before stopping it. The API decides whether one is needed (only when clinic data changed since
 * the last backup) and where it goes (the folder chosen in Settings, else the fallback, else the
 * app's own folder). Never throws: closing the app must never be blocked by a failed backup — the
 * next start catches up.
 */

/** Header + cookie the API checks (backend `INTERNAL_TOKEN_HEADER`, `LOCAL_ACCESS_COOKIE`). */
export const INTERNAL_TOKEN_HEADER = 'x-internal-token'
export const ACCESS_COOKIE = 'app_access'

/** A big database can take a while; past this the app closes anyway (next start catches up). */
export const EXIT_BACKUP_TIMEOUT_MS = 5 * 60 * 1000

export type ExitBackupOptions = {
  origin: string
  internalToken: string
  accessToken: string
  timeoutMs?: number
  /**
   * Back up even when nothing changed: an update installs right after. That copy goes to the
   * folder chosen in Settings (often a USB drive), unlike the update's own safety copy of the
   * database folder, which stays on this disk.
   */
  force?: boolean
  fetchImpl?: typeof fetch
}

/** Returns a short outcome for the log, e.g. `CREATED backup-….sql.gz` or `SKIPPED no-changes`. */
export async function requestExitBackup(options: ExitBackupOptions): Promise<string> {
  const { origin, internalToken, accessToken } = options
  const fetchImpl = options.fetchImpl ?? fetch
  try {
    const response = await fetchImpl(`${origin}/api/v1/backups/auto`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [INTERNAL_TOKEN_HEADER]: internalToken,
        Cookie: `${ACCESS_COOKIE}=${accessToken}`,
      },
      body: JSON.stringify({ trigger: 'ON_CLOSE', ...(options.force ? { force: true } : {}) }),
      signal: AbortSignal.timeout(options.timeoutMs ?? EXIT_BACKUP_TIMEOUT_MS),
    })
    const body = (await response.json().catch(() => ({}))) as {
      status?: string
      reason?: string
      code?: string
      backup?: { fileName?: string }
    }
    if (!response.ok) return `FAILED ${response.status} ${body.code ?? ''}`.trim()
    return [body.status, body.backup?.fileName ?? body.reason].filter(Boolean).join(' ')
  } catch (error) {
    return `FAILED ${(error as Error).name}: ${(error as Error).message}`
  }
}
