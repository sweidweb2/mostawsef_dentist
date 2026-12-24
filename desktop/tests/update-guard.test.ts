import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  assertNotDowngrade,
  NewerDataError,
  readLastRunVersion,
  settlePendingUpdate,
  takeSnapshot,
  writeLastRunVersion,
  writePendingUpdate,
} from '../src/update-guard.js'

let root: string
let dataDir: string
let snapshotsDir: string

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'update-guard-'))
  dataDir = path.join(root, 'database')
  snapshotsDir = path.join(root, 'update-snapshots')
  fs.mkdirSync(path.join(dataDir, 'base'), { recursive: true })
  fs.writeFileSync(path.join(dataDir, 'PG_VERSION'), '18\n')
  fs.writeFileSync(path.join(dataDir, 'base', 'table'), 'patients')
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 10, minute))

describe('last-run version', () => {
  it('round-trips, and reads as null when missing or corrupt', () => {
    const file = path.join(root, 'last-run.json')
    expect(readLastRunVersion(file)).toBeNull()

    writeLastRunVersion(file, '0.1.2')
    expect(readLastRunVersion(file)).toBe('0.1.2')

    fs.writeFileSync(file, '{not json')
    expect(readLastRunVersion(file)).toBeNull()
  })

  it('reads a value that is not a version as null (it must not block the start)', () => {
    const file = path.join(root, 'last-run.json')
    for (const bad of ['', 'abc', '../../x', '1.2']) {
      fs.writeFileSync(file, JSON.stringify({ lastRunVersion: bad }))
      expect(readLastRunVersion(file)).toBeNull()
      expect(() => assertNotDowngrade(readLastRunVersion(file), '0.1.0')).not.toThrow()
    }
  })
})

describe('assertNotDowngrade', () => {
  it('allows a first run, the same version and an upgrade', () => {
    expect(() => assertNotDowngrade(null, '0.1.0')).not.toThrow()
    expect(() => assertNotDowngrade('0.1.0', '0.1.0')).not.toThrow()
    expect(() => assertNotDowngrade('0.1.0', '0.1.1')).not.toThrow()
    expect(() => assertNotDowngrade('0.1.1-local.2', '0.1.1')).not.toThrow()
  })

  it('refuses an older app on newer data', () => {
    expect(() => assertNotDowngrade('0.2.0', '0.1.9')).toThrow(NewerDataError)
    expect(() => assertNotDowngrade('0.1.1', '0.1.1-local.5')).toThrow(/Install version 0.1.1/)
  })
})

describe('takeSnapshot', () => {
  it('copies the whole data folder', () => {
    const copy = takeSnapshot({ dataDir, snapshotsDir, from: '0.1.0', to: '0.1.1', now: at(0) })

    expect(path.basename(copy)).toBe('2026-12-23T10-00-00-000Z_0.1.0_to_0.1.1')
    expect(fs.readFileSync(path.join(copy, 'base', 'table'), 'utf8')).toBe('patients')
    expect(fs.readFileSync(path.join(copy, 'PG_VERSION'), 'utf8')).toBe('18\n')
  })

  it('keeps the first copy when the same update is retried', () => {
    const first = takeSnapshot({ dataDir, snapshotsDir, from: '0.1.0', to: '0.1.1', now: at(0) })
    // The failed update half-changed the data; the retry must not replace the good copy.
    fs.writeFileSync(path.join(dataDir, 'base', 'table'), 'half migrated')

    const second = takeSnapshot({ dataDir, snapshotsDir, from: '0.1.0', to: '0.1.1', now: at(5) })

    expect(second).toBe(first)
    expect(fs.readFileSync(path.join(first, 'base', 'table'), 'utf8')).toBe('patients')
    expect(fs.readdirSync(snapshotsDir)).toHaveLength(1)
  })

  it('names an unknown previous version', () => {
    const copy = takeSnapshot({ dataDir, snapshotsDir, from: null, to: '0.1.0', now: at(0) })
    expect(copy).toMatch(/_unknown_to_0\.1\.0$/)
  })

  it('keeps only the newest copies', () => {
    for (let i = 0; i < 5; i++) {
      takeSnapshot({ dataDir, snapshotsDir, from: `0.1.${i}`, to: `0.1.${i + 1}`, now: at(i) })
    }

    expect(fs.readdirSync(snapshotsDir).sort()).toEqual([
      '2026-12-23T10-02-00-000Z_0.1.2_to_0.1.3',
      '2026-12-23T10-03-00-000Z_0.1.3_to_0.1.4',
      '2026-12-23T10-04-00-000Z_0.1.4_to_0.1.5',
    ])
  })

  it('discards an interrupted copy and never counts it', () => {
    fs.mkdirSync(path.join(snapshotsDir, '2026-12-23T09-00-00-000Z_0.1.0_to_0.1.1.partial'), {
      recursive: true,
    })

    const copy = takeSnapshot({ dataDir, snapshotsDir, from: '0.1.0', to: '0.1.1', now: at(0) })

    expect(fs.readdirSync(snapshotsDir)).toEqual([path.basename(copy)])
  })

  it('fails with a clear message, leaving nothing behind, when the copy fails', () => {
    expect(() =>
      takeSnapshot({
        dataDir: path.join(root, 'missing'),
        snapshotsDir,
        from: '0.1.0',
        to: '0.1.1',
      }),
    ).toThrow(/Could not make a safety copy/)
    expect(fs.readdirSync(snapshotsDir)).toEqual([])
  })
})

describe('pending update (did the last install land?)', () => {
  it('reports nothing when no update was attempted', () => {
    expect(settlePendingUpdate(path.join(root, 'pending-update.json'), '0.1.0')).toEqual({
      status: 'none',
    })
  })

  it('reports an installed update once, then forgets it', () => {
    const file = path.join(root, 'pending-update.json')
    writePendingUpdate(file, '0.1.0', '0.1.1')

    expect(settlePendingUpdate(file, '0.1.1')).toEqual({
      status: 'installed',
      from: '0.1.0',
      to: '0.1.1',
    })
    expect(fs.existsSync(file)).toBe(false)
    expect(settlePendingUpdate(file, '0.1.1')).toEqual({ status: 'none' })
  })

  it('reports an update that did not land (still the old version)', () => {
    const file = path.join(root, 'pending-update.json')
    writePendingUpdate(file, '0.1.0', '0.1.1')

    expect(settlePendingUpdate(file, '0.1.0')).toEqual({
      status: 'failed',
      from: '0.1.0',
      to: '0.1.1',
    })
  })

  it('ignores and removes a damaged marker', () => {
    const file = path.join(root, 'pending-update.json')
    for (const content of ['{broken', JSON.stringify({ from: '0.1.0', to: 'soon' })]) {
      fs.writeFileSync(file, content)
      expect(settlePendingUpdate(file, '0.1.0')).toEqual({ status: 'none' })
      expect(fs.existsSync(file)).toBe(false)
    }
  })
})
