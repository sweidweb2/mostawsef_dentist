import fs from 'node:fs'

export const MAX_LOG_BYTES = 10 * 1024 * 1024
export const KEEP_ROTATED = 3

/**
 * Size-based rotation, run at startup before a log is opened: `x.log` → `x.log.1` → … →
 * `x.log.<keep>` (oldest dropped). Keeps a clinic PC's disk from filling up over the years.
 */
export function rotateLog(file: string, maxBytes = MAX_LOG_BYTES, keep = KEEP_ROTATED): boolean {
  let size: number
  try {
    size = fs.statSync(file).size
  } catch {
    return false // no log yet
  }
  if (size < maxBytes) return false

  try {
    fs.rmSync(`${file}.${keep}`, { force: true })
    for (let index = keep - 1; index >= 1; index -= 1) {
      if (fs.existsSync(`${file}.${index}`)) {
        fs.renameSync(`${file}.${index}`, `${file}.${index + 1}`)
      }
    }
    fs.renameSync(file, `${file}.1`)
    return true
  } catch {
    // Best-effort: on Windows a leftover process (e.g. a crashed postgres) can still hold the
    // file open. Never block startup over log housekeeping — try again next launch.
    return false
  }
}
