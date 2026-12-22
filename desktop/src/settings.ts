import { randomBytes } from 'node:crypto'
import fs from 'node:fs'

/** Per-install secrets, generated on first launch and kept in the user's app-data folder. */
export type DesktopSettings = {
  /** Superuser (`postgres`) password: initdb, migrations, role setup. Never given to the API. */
  dbPassword: string
  /** Password of the least-privilege role the API connects as. */
  appDbPassword: string
  jwtAccessSecret: string
  jwtRefreshSecret: string
}

/**
 * Encrypts the file at rest — in the app, Electron `safeStorage` (Windows DPAPI: only this
 * Windows account can decrypt). `fs` modes like 0o600 do nothing on Windows.
 */
export type SettingsCipher = {
  encrypt: (plain: string) => Buffer
  decrypt: (encrypted: Buffer) => string
}

/** On-disk shape when encrypted. A file without `encrypted` is a legacy plain-JSON one. */
type EncryptedFile = { encrypted: string }

const secret = () => randomBytes(32).toString('hex')

function readExisting(file: string, cipher: SettingsCipher | undefined) {
  if (!fs.existsSync(file)) return { values: {} as Partial<DesktopSettings>, wasEncrypted: false }
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<DesktopSettings> | EncryptedFile
  if ('encrypted' in raw && typeof raw.encrypted === 'string') {
    if (!cipher) {
      throw new Error('settings.json is encrypted but no decryption is available')
    }
    const plain = cipher.decrypt(Buffer.from(raw.encrypted, 'base64'))
    return { values: JSON.parse(plain) as Partial<DesktopSettings>, wasEncrypted: true }
  }
  return { values: raw as Partial<DesktopSettings>, wasEncrypted: false }
}

/**
 * Loads the secrets, generating any that are missing. With a cipher, the file is (re)written
 * encrypted — a legacy plain file is upgraded on the first launch that has one.
 */
export function loadOrCreateSettings(file: string, cipher?: SettingsCipher): DesktopSettings {
  const { values: existing, wasEncrypted } = readExisting(file, cipher)

  const settings: DesktopSettings = {
    dbPassword: existing.dbPassword ?? secret(),
    appDbPassword: existing.appDbPassword ?? secret(),
    jwtAccessSecret: existing.jwtAccessSecret ?? secret(),
    jwtRefreshSecret: existing.jwtRefreshSecret ?? secret(),
  }

  const changed = JSON.stringify(settings) !== JSON.stringify(existing)
  const upgrade = Boolean(cipher) && !wasEncrypted
  if (changed || upgrade) {
    const body: DesktopSettings | EncryptedFile = cipher
      ? { encrypted: cipher.encrypt(JSON.stringify(settings)).toString('base64') }
      : settings
    // Write-then-rename: a crash mid-write must never leave a half file (secrets lost = DB locked).
    const temp = `${file}.tmp`
    fs.writeFileSync(temp, JSON.stringify(body, null, 2), { mode: 0o600 })
    fs.renameSync(temp, file)
  }
  return settings
}
