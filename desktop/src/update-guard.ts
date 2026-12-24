/**
 * What happens to the clinic's data when the installed app version changes.
 *
 * 1. Downgrade guard: `last-run.json` remembers the newest app version that opened this data.
 *    An older app must never open it — the newer version may have migrated the database into a
 *    shape the older one doesn't understand.
 * 2. Safety copy: on the first start of a new version, before any migration runs, the whole
 *    PostgreSQL data folder is copied while the server is stopped (an exact, restorable
 *    snapshot). The last few copies are kept; older ones are deleted.
 * 3. Unfinished update: `pending-update.json` is written right before the installer runs. If the
 *    next start is still the old version (power cut, installer failed…), the user is told.
 */
import fs from 'node:fs'
import path from 'node:path'

import { compareVersions, parseVersion } from './version.js'

/** How many safety copies to keep. */
export const SNAPSHOTS_TO_KEEP = 3

const PARTIAL_SUFFIX = '.partial'

type RunState = { lastRunVersion: string }

/**
 * The version in `last-run.json`; null when missing, unreadable or not a version (a damaged file
 * must neither stop the app in the downgrade check nor end up in a safety-copy folder name).
 */
export function readLastRunVersion(stateFile: string): string | null {
  try {
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as Partial<RunState>
    const version = state.lastRunVersion
    return typeof version === 'string' && parseVersion(version) ? version.trim() : null
  } catch {
    return null
  }
}

/** Written after a successful start (migrations done), so a failed update is retried. */
export function writeLastRunVersion(stateFile: string, version: string): void {
  const state: RunState = { lastRunVersion: version }
  const tmp = `${stateFile}.tmp`
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`)
  fs.renameSync(tmp, stateFile)
}

type PendingUpdate = { from: string; to: string }

/** Written just before the installer runs (`pending-update.json`). */
export function writePendingUpdate(file: string, from: string, to: string): void {
  const pending: PendingUpdate = { from, to }
  fs.writeFileSync(file, `${JSON.stringify(pending, null, 2)}\n`)
}

export type UpdateOutcome =
  | { status: 'none' }
  | { status: 'installed'; from: string; to: string }
  /** The installer ran (or should have) but this is still the old version. */
  | { status: 'failed'; from: string; to: string }

/**
 * At startup: did the update attempted last time land? Reads and removes the marker, so each
 * attempt is reported once. A damaged marker counts as no attempt.
 */
export function settlePendingUpdate(file: string, appVersion: string): UpdateOutcome {
  let pending: Partial<PendingUpdate>
  try {
    pending = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<PendingUpdate>
  } catch {
    fs.rmSync(file, { force: true })
    return { status: 'none' }
  }
  fs.rmSync(file, { force: true })

  const { from, to } = pending
  if (typeof from !== 'string' || typeof to !== 'string' || !parseVersion(to)) {
    return { status: 'none' }
  }
  return compareVersions(appVersion, to) >= 0
    ? { status: 'installed', from, to }
    : { status: 'failed', from, to }
}

export class NewerDataError extends Error {
  constructor(
    readonly dataVersion: string,
    readonly appVersion: string,
  ) {
    super(
      `This computer's data was last opened by a newer version of the app (${dataVersion}). ` +
        `This version (${appVersion}) is older and cannot open it safely.\n\n` +
        `Install version ${dataVersion} or newer. Your data has not been changed.`,
    )
    this.name = 'NewerDataError'
  }
}

/** Throws when this app is older than the version that last opened the data. */
export function assertNotDowngrade(lastRunVersion: string | null, appVersion: string): void {
  if (lastRunVersion && compareVersions(lastRunVersion, appVersion) > 0) {
    throw new NewerDataError(lastRunVersion, appVersion)
  }
}

function snapshotPrefix(from: string | null, to: string): string {
  return `${from ?? 'unknown'}_to_${to}`
}

function completedSnapshots(snapshotsDir: string): string[] {
  if (!fs.existsSync(snapshotsDir)) return []
  return fs
    .readdirSync(snapshotsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.endsWith(PARTIAL_SUFFIX))
    .map((entry) => entry.name)
    .sort() // names start with a sortable timestamp: oldest first
}

export type SnapshotOptions = {
  /** PostgreSQL data folder (PGDATA). The server must be stopped. */
  dataDir: string
  snapshotsDir: string
  /** Version that last ran on this data (null: unknown, e.g. installed before this feature). */
  from: string | null
  to: string
  now?: Date
  keep?: number
}

/**
 * Copies `dataDir` into `snapshotsDir/<timestamp>_<from>_to_<to>` and returns its path.
 *
 * At most one copy per update: if one already exists for the same `from → to` (the update
 * failed and the app is started again), that copy is returned untouched — it is the only one
 * guaranteed to hold the data from before the update.
 */
export function takeSnapshot({
  dataDir,
  snapshotsDir,
  from,
  to,
  now = new Date(),
  keep = SNAPSHOTS_TO_KEEP,
}: SnapshotOptions): string {
  const prefix = snapshotPrefix(from, to)
  const existing = completedSnapshots(snapshotsDir).find((name) => name.endsWith(`_${prefix}`))
  if (existing) return path.join(snapshotsDir, existing)

  fs.mkdirSync(snapshotsDir, { recursive: true })
  // Leftovers of a copy that was interrupted (power cut, disk full) are never a usable copy.
  for (const entry of fs.readdirSync(snapshotsDir)) {
    if (entry.endsWith(PARTIAL_SUFFIX)) {
      fs.rmSync(path.join(snapshotsDir, entry), { recursive: true, force: true })
    }
  }

  const stamp = now.toISOString().replace(/[:.]/g, '-')
  const target = path.join(snapshotsDir, `${stamp}_${prefix}`)
  const partial = `${target}${PARTIAL_SUFFIX}`
  try {
    fs.cpSync(dataDir, partial, { recursive: true })
    fs.renameSync(partial, target)
  } catch (error) {
    fs.rmSync(partial, { recursive: true, force: true })
    throw new Error(
      `Could not make a safety copy of the data before updating it: ${(error as Error).message}. ` +
        'Free some disk space and start the app again. Your data has not been changed.',
      { cause: error },
    )
  }

  const all = completedSnapshots(snapshotsDir)
  for (const old of all.slice(0, Math.max(0, all.length - keep))) {
    fs.rmSync(path.join(snapshotsDir, old), { recursive: true, force: true })
  }
  return target
}
