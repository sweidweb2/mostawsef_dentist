import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { loadOrCreateSettings, type SettingsCipher } from '../src/settings.js'

/** Reversible stand-in for safeStorage (tests run without Electron). */
const fakeCipher: SettingsCipher = {
  encrypt: (plain) => Buffer.from(`enc:${plain}`).reverse(),
  decrypt: (data) => Buffer.from(data).reverse().toString().replace(/^enc:/, ''),
}

describe('loadOrCreateSettings', () => {
  let dir: string
  let file: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-settings-'))
    file = path.join(dir, 'settings.json')
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('generates long random secrets on first launch and persists them', () => {
    const settings = loadOrCreateSettings(file)

    expect(settings.dbPassword).toMatch(/^[0-9a-f]{64}$/)
    expect(settings.jwtAccessSecret).toMatch(/^[0-9a-f]{64}$/)
    expect(settings.jwtRefreshSecret).toMatch(/^[0-9a-f]{64}$/)
    expect(settings.appDbPassword).toMatch(/^[0-9a-f]{64}$/)
    expect(new Set(Object.values(settings)).size).toBe(4)
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(settings)
  })

  it('returns the same secrets on later launches', () => {
    const first = loadOrCreateSettings(file)
    const second = loadOrCreateSettings(file)

    expect(second).toEqual(first)
  })

  it('keeps existing values and only fills in missing ones', () => {
    fs.writeFileSync(file, JSON.stringify({ dbPassword: 'existing-db-password' }))

    const settings = loadOrCreateSettings(file)

    expect(settings.dbPassword).toBe('existing-db-password')
    expect(settings.jwtAccessSecret).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(settings)
  })

  it('writes the file encrypted when a cipher is given', () => {
    const settings = loadOrCreateSettings(file, fakeCipher)

    const raw = fs.readFileSync(file, 'utf8')
    expect(raw).not.toContain(settings.dbPassword)
    expect(Object.keys(JSON.parse(raw))).toEqual(['encrypted'])
    expect(loadOrCreateSettings(file, fakeCipher)).toEqual(settings)
  })

  it('upgrades a legacy plain file to encrypted, keeping its secrets', () => {
    const legacy = {
      dbPassword: 'db',
      jwtAccessSecret: 'access',
      jwtRefreshSecret: 'refresh',
    }
    fs.writeFileSync(file, JSON.stringify(legacy))

    const settings = loadOrCreateSettings(file, fakeCipher)

    expect(settings).toMatchObject(legacy)
    expect(fs.readFileSync(file, 'utf8')).not.toContain('refresh')
    expect(loadOrCreateSettings(file, fakeCipher)).toEqual(settings)
  })

  it('refuses to regenerate secrets when an encrypted file cannot be decrypted', () => {
    loadOrCreateSettings(file, fakeCipher)

    expect(() => loadOrCreateSettings(file)).toThrow(/encrypted/)
  })
})
