import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  DEFAULT_PREFERENCES,
  parsePreferencesPatch,
  readPreferences,
  writePreferences,
} from '../src/preferences.js'

describe('desktop preferences', () => {
  let dir: string
  let file: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-prefs-'))
    file = path.join(dir, 'preferences.json')
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('defaults to off when there is no file or it is damaged', () => {
    expect(readPreferences(file)).toEqual(DEFAULT_PREFERENCES)
    fs.writeFileSync(file, '{not json')
    expect(readPreferences(file)).toEqual(DEFAULT_PREFERENCES)
    fs.writeFileSync(file, JSON.stringify({ runInBackground: 'yes', startWithWindows: true }))
    expect(readPreferences(file)).toEqual({ runInBackground: false, startWithWindows: true })
  })

  it('saves a change and reads it back', () => {
    const saved = writePreferences(file, DEFAULT_PREFERENCES, { runInBackground: true })
    expect(saved).toEqual({ runInBackground: true, startWithWindows: false })
    expect(readPreferences(file)).toEqual(saved)
    expect(fs.existsSync(`${file}.tmp`)).toBe(false)
  })

  it('accepts only known keys with boolean values from the web page', () => {
    expect(parsePreferencesPatch({ startWithWindows: true })).toEqual({ startWithWindows: true })
    expect(parsePreferencesPatch({})).toEqual({})
    expect(parsePreferencesPatch({ startWithWindows: 'true' })).toBeNull()
    expect(parsePreferencesPatch({ runInBackground: true, extra: 1 })).toBeNull()
    expect(parsePreferencesPatch(null)).toBeNull()
    expect(parsePreferencesPatch([true])).toBeNull()
  })
})
