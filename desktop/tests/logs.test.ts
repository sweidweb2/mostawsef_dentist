import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { rotateLog } from '../src/logs.js'

describe('rotateLog', () => {
  let dir: string
  let file: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-logs-'))
    file = path.join(dir, 'api.log')
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('does nothing when the log does not exist or is small', () => {
    expect(rotateLog(file, 100)).toBe(false)
    fs.writeFileSync(file, 'short')
    expect(rotateLog(file, 100)).toBe(false)
    expect(fs.readFileSync(file, 'utf8')).toBe('short')
  })

  it('moves a large log to .1 and shifts older ones, dropping the oldest', () => {
    fs.writeFileSync(`${file}.1`, 'gen1')
    fs.writeFileSync(`${file}.2`, 'gen2')
    fs.writeFileSync(`${file}.3`, 'gen3')
    fs.writeFileSync(file, 'x'.repeat(200))

    expect(rotateLog(file, 100, 3)).toBe(true)

    expect(fs.existsSync(file)).toBe(false)
    expect(fs.readFileSync(`${file}.1`, 'utf8')).toBe('x'.repeat(200))
    expect(fs.readFileSync(`${file}.2`, 'utf8')).toBe('gen1')
    expect(fs.readFileSync(`${file}.3`, 'utf8')).toBe('gen2')
    expect(fs.existsSync(`${file}.4`)).toBe(false)
  })
})
