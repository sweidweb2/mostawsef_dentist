import { randomBytes } from 'node:crypto'
import fs from 'node:fs'

/** Per-install secrets, generated on first launch and kept in the user's app-data folder. */
export type DesktopSettings = {
  dbPassword: string
  jwtAccessSecret: string
  jwtRefreshSecret: string
}

const secret = () => randomBytes(32).toString('hex')

export function loadOrCreateSettings(file: string): DesktopSettings {
  let existing: Partial<DesktopSettings> = {}
  if (fs.existsSync(file)) {
    existing = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<DesktopSettings>
  }

  const settings: DesktopSettings = {
    dbPassword: existing.dbPassword ?? secret(),
    jwtAccessSecret: existing.jwtAccessSecret ?? secret(),
    jwtRefreshSecret: existing.jwtRefreshSecret ?? secret(),
  }

  if (JSON.stringify(settings) !== JSON.stringify(existing)) {
    fs.writeFileSync(file, JSON.stringify(settings, null, 2), { mode: 0o600 })
  }
  return settings
}
