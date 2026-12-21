import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { loadOrCreateSettings } from '../src/settings.js'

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
    expect(new Set(Object.values(settings)).size).toBe(3)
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
})
