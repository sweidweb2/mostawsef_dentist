import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ActivityLogger } from '../../src/modules/activity-logs/index.js'
import {
  type BackupsServiceDeps,
  createBackupsService,
  RESET_KEEPS_TABLES,
  RESTORE_KEEPS_TABLES,
} from '../../src/modules/backups/backups.service.js'
import { createLocalBackupStorage } from '../../src/modules/backups/backups.storage.js'
import type { BackupSettingsInput } from '../../src/modules/backups/backups.types.js'
import { AT, fakeRepository, record } from '../helpers/backups-fakes.js'

const SETTINGS: BackupSettingsInput = {
  folder: null,
  fallbackFolder: null,
  autoEnabled: true,
  keepAutomatic: 30,
  autoFormat: 'DUMP',
}

describe('backups service', () => {
  let root: string
  let appDir: string
  const activity = { record: vi.fn<ActivityLogger['record']>(async () => {}) }

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'backups-test-'))
    appDir = path.join(root, 'app')
    activity.record.mockClear()
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  })

  function setup(
    overrides: Partial<Parameters<typeof fakeRepository>[0]> = {},
    deps: Partial<BackupsServiceDeps> = {},
  ) {
    const fake = fakeRepository(overrides)
    const service = createBackupsService({
      repository: fake.repository,
      storage: createLocalBackupStorage(appDir),
      appName: 'App',
      settingsEditable: true,
      activity,
      now: () => AT,
      ...deps,
    })
    return { ...fake, service }
  }

  const actions = () => activity.record.mock.calls.map(([event]) => event.action)

  describe('taking a backup', () => {
    it('writes the file, stores size + checksum + trigger, and logs the activity', async () => {
      const { service } = setup()

      const backup = await service.create('DUMP', 'u1')

      expect(backup).toMatchObject({
        status: 'SUCCEEDED',
        format: 'DUMP',
        trigger: 'MANUAL',
        directory: appDir,
        usedFallback: false,
        fileAvailable: true,
      })
      expect(backup.fileName).toMatch(/^backup-20261223-101500-[0-9a-f]{6}\.sql\.gz$/)
      expect(backup.checksum).toMatch(/^[0-9a-f]{64}$/)
      const bytes = await readFile(path.join(appDir, backup.fileName))
      expect(backup.sizeBytes).toBe(bytes.length)
      expect(gunzipSync(bytes).toString('utf8')).toContain('INSERT INTO "doctors"')
      expect(actions()).toEqual(['backup.create'])
    })

    it('reruns an earlier backup with its format', async () => {
      const { service } = setup()
      const first = await service.create('JSON', 'u1')

      const again = await service.rerun(first.id, 'u1')

      expect(again).toMatchObject({ format: 'JSON', trigger: 'MANUAL' })
      expect(again.id).not.toBe(first.id)
      expect(await readdir(appDir)).toHaveLength(2)
    })

    it('marks the row FAILED, removes the partial file and rethrows when the snapshot fails', async () => {
      const { service, rows } = setup({
        snapshot: async () => {
          throw new Error('connection lost')
        },
      })

      await expect(service.create('SQL', 'u1')).rejects.toThrow('connection lost')

      expect([...rows.values()][0]).toMatchObject({
        status: 'FAILED',
        error: 'Error: connection lost',
      })
      expect(await readdir(appDir)).toEqual([])
      expect(activity.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'backup.create', outcome: 'FAILURE' }),
      )
    })

    it('refuses a second backup while one is running', async () => {
      let release: () => void = () => {}
      let started = false
      const { service } = setup({
        snapshot: async (read) => {
          started = true
          await new Promise<void>((resolve) => (release = resolve))
          const { fakeReader } = await import('../helpers/backups-fakes.js')
          return read(fakeReader())
        },
      })

      const first = service.create('SQL', 'u1')
      await vi.waitFor(() => expect(started).toBe(true))
      await expect(service.create('SQL', 'u1')).rejects.toMatchObject({
        status: 409,
        code: 'BACKUP_IN_PROGRESS',
      })
      release()
      await expect(first).resolves.toMatchObject({ status: 'SUCCEEDED' })
    })

    it('without a backup folder: lists history but refuses new backups', async () => {
      const { service } = setup({}, { storage: null })

      await expect(service.list({ page: 1, limit: 20 })).resolves.toMatchObject({ data: [] })
      await expect(service.create('JSON', 'u1')).rejects.toMatchObject({
        status: 503,
        code: 'BACKUPS_DISABLED',
      })
    })
  })

  describe('chosen folder and fallback', () => {
    it('writes to the chosen folder when it is available', async () => {
      const usb = path.join(root, 'usb')
      await mkdir(usb)
      const { service, state } = setup()
      state.settings = { ...SETTINGS, folder: usb }

      const backup = await service.create('SQL', null)

      expect(backup).toMatchObject({ directory: usb, usedFallback: false })
      expect(await readdir(usb)).toEqual([backup.fileName])
    })

    it('uses the fallback folder when the chosen one is gone (drive unplugged)', async () => {
      const fallback = path.join(root, 'fallback')
      await mkdir(fallback)
      const { service, state } = setup()
      state.settings = {
        ...SETTINGS,
        folder: path.join(root, 'unplugged'),
        fallbackFolder: fallback,
      }

      const backup = await service.create('SQL', null)

      expect(backup).toMatchObject({ directory: fallback, usedFallback: true })
      expect(await readdir(fallback)).toEqual([backup.fileName])
    })

    it("uses the app's own folder when neither is available", async () => {
      const { service, state } = setup()
      state.settings = {
        ...SETTINGS,
        folder: path.join(root, 'gone'),
        fallbackFolder: path.join(root, 'also-gone'),
      }

      const backup = await service.create('SQL', null)

      expect(backup).toMatchObject({ directory: appDir, usedFallback: true })
    })

    it('keeps each backup where it was written when the folder setting changes later', async () => {
      const first = path.join(root, 'first')
      const second = path.join(root, 'second')
      await mkdir(first)
      await mkdir(second)
      const { service, state } = setup()
      state.settings = { ...SETTINGS, folder: first }
      const old = await service.create('JSON', null)
      state.settings = { ...SETTINGS, folder: second }
      await service.create('JSON', null)

      const download = await service.openDownload(old.id)
      const closed = once(download.stream, 'close')
      download.stream.destroy()
      await closed

      const page = await service.list({ page: 1, limit: 20 })
      expect(page.data.map((b) => [b.directory, b.fileAvailable])).toEqual([
        [second, true],
        [first, true],
      ])
    })

    it('shows a backup on a folder that disappeared as "file not available"', async () => {
      const usb = path.join(root, 'usb')
      await mkdir(usb)
      const { service, state } = setup()
      state.settings = { ...SETTINGS, folder: usb }
      const backup = await service.create('SQL', null)
      await rm(usb, { recursive: true })

      const page = await service.list({ page: 1, limit: 20 })
      expect(page.data[0]).toMatchObject({ id: backup.id, fileAvailable: false })
      await expect(service.openDownload(backup.id)).rejects.toMatchObject({
        code: 'BACKUP_FILE_MISSING',
      })
    })
  })

  describe('automatic backups', () => {
    it('skips when turned off, and when nothing changed since the last backup', async () => {
      const { service, state } = setup({}, { countChangesSince: async () => 0 })
      state.settings = { ...SETTINGS, autoEnabled: false }
      await expect(service.runAutomatic('ON_CLOSE')).resolves.toEqual({
        status: 'SKIPPED',
        reason: 'turned-off',
      })

      state.settings = SETTINGS
      await service.create('SQL', null)
      await expect(service.runAutomatic('ON_CLOSE')).resolves.toEqual({
        status: 'SKIPPED',
        reason: 'no-changes',
      })
    })

    it('backs up in the configured format when data changed, tagged with its trigger', async () => {
      const countChangesSince = vi.fn(async () => 4)
      const { service, state } = setup({}, { countChangesSince })
      state.settings = { ...SETTINGS, autoFormat: 'JSON' }
      await service.create('SQL', null)

      const outcome = await service.runAutomatic('ON_CLOSE')

      expect(outcome).toMatchObject({
        status: 'CREATED',
        backup: { trigger: 'ON_CLOSE', format: 'JSON', createdBy: null },
      })
      expect(countChangesSince).toHaveBeenCalledWith(expect.any(Date))
    })

    it('keeps only the newest N automatic backups; manual ones are never deleted', async () => {
      const { service, state, rows } = setup({}, { countChangesSince: async () => 1 })
      state.settings = { ...SETTINGS, keepAutomatic: 3 }
      const manual = await service.create('SQL', null)
      for (let i = 0; i < 5; i += 1) await service.runAutomatic('ON_CLOSE')

      const left = [...rows.values()]
      expect(left.filter((r) => r.trigger === 'ON_CLOSE')).toHaveLength(3)
      expect(rows.has(manual.id)).toBe(true)
      expect(await readdir(appDir)).toHaveLength(4)
      expect(actions()).toContain('backup.prune')
    })

    it('leaves an old backup on an unplugged drive for a later clean-up', async () => {
      const usb = path.join(root, 'usb')
      await mkdir(usb)
      const { service, state, rows } = setup({}, { countChangesSince: async () => 1 })
      state.settings = { ...SETTINGS, folder: usb, keepAutomatic: 3 }
      const onUsb = await service.runAutomatic('ON_CLOSE')
      await rm(usb, { recursive: true })
      state.settings = { ...SETTINGS, keepAutomatic: 3 }
      for (let i = 0; i < 4; i += 1) await service.runAutomatic('ON_CLOSE')

      expect(onUsb.status).toBe('CREATED')
      if (onUsb.status === 'CREATED') expect(rows.has(onUsb.backup.id)).toBe(true)
    })
  })

  describe('restore', () => {
    it('takes a safety backup first, then restores clinic data only', async () => {
      const { service, state, rows } = setup()
      const backup = await service.create('SQL', 'u1')

      const result = await service.restore(backup.id, 'u1')

      expect(result.safetyBackup).toMatchObject({ trigger: 'BEFORE_RESTORE', format: 'DUMP' })
      expect(rows.get(result.safetyBackup.id)?.status).toBe('SUCCEEDED')
      expect(state.restored.map((e) => e.table)).toEqual(['doctors', 'doctors', 'works'])
      expect(result).toMatchObject({ backupId: backup.id, tableCount: 2, rowCount: 3 })
      expect(state.restoreKeep).toBe(RESTORE_KEEPS_TABLES)
      for (const kept of ['users', 'backups', 'activity_logs', 'app_settings']) {
        expect(RESTORE_KEEPS_TABLES.has(kept)).toBe(true)
      }
      expect(actions()).toEqual(['backup.create', 'backup.create', 'backup.restore'])
    })

    it('refuses a backup made by a newer version of the app', async () => {
      const { service, state, rows } = setup()
      const backup = await service.create('SQL', null)
      rows.set(backup.id, { ...rows.get(backup.id)!, schemaVersion: '99991231000000_future' })

      await expect(service.restore(backup.id, null)).rejects.toMatchObject({
        status: 409,
        code: 'BACKUP_FROM_NEWER_VERSION',
      })
      expect(state.restored).toEqual([])
    })

    it('refuses an unfinished backup or one whose file is gone', async () => {
      const { service, rows } = setup()
      rows.set('f1', record({ id: 'f1', status: 'FAILED' }))
      await expect(service.restore('f1', null)).rejects.toMatchObject({ code: 'BACKUP_NOT_READY' })

      const backup = await service.create('SQL', null)
      await rm(path.join(appDir, backup.fileName))
      await expect(service.restore(backup.id, null)).rejects.toMatchObject({
        code: 'BACKUP_FILE_MISSING',
      })
    })

    it('a failing restore is reported and answered with a clear 422 (nothing changed)', async () => {
      const reportError = vi.fn(async () => {})
      const { service } = setup(
        {
          restore: async () => {
            throw new Error('null value in column "createdAt" violates not-null constraint')
          },
        },
        { reportError },
      )
      const backup = await service.create('SQL', null)

      await expect(service.restore(backup.id, null)).rejects.toMatchObject({
        status: 422,
        code: 'BACKUP_RESTORE_FAILED',
      })
      expect(reportError).toHaveBeenCalledWith(expect.any(Error), {
        backupId: backup.id,
        job: 'backup-restore',
      })
    })
  })

  describe('reset data', () => {
    const checkPassword = vi.fn(async (_userId: string, password: string) => password === 'right')
    const RIGHT = { password: 'right', keepPriceList: false }

    it('checks the password, takes a safety backup, then empties all but the kept tables', async () => {
      const { service, state, rows } = setup({}, { checkPassword })

      const result = await service.resetData('u1', RIGHT)

      expect(checkPassword).toHaveBeenCalledWith('u1', 'right')
      expect(result.safetyBackup).toMatchObject({ trigger: 'BEFORE_RESET', format: 'DUMP' })
      expect(rows.get(result.safetyBackup.id)?.status).toBe('SUCCEEDED')
      expect(result).toMatchObject({ tableCount: 12, rowCount: 40, usersRemoved: 2 })
      expect(state.reset).toEqual({ keep: RESET_KEEPS_TABLES, keepUserId: 'u1' })
      for (const kept of ['users', 'profiles', 'backups', 'app_settings', '_prisma_migrations']) {
        expect(RESET_KEEPS_TABLES.has(kept)).toBe(true)
      }
      // Logs and the price list are emptied unless asked otherwise.
      for (const emptied of ['activity_logs', 'error_logs', 'work_categories', 'patients']) {
        expect(RESET_KEEPS_TABLES.has(emptied)).toBe(false)
      }
      expect(actions()).toEqual(['backup.create', 'data.reset'])
    })

    it('keeps the price list when asked', async () => {
      const { service, state } = setup({}, { checkPassword })

      await service.resetData('u1', { password: 'right', keepPriceList: true })

      expect(state.reset?.keep.has('work_categories')).toBe(true)
      expect(state.reset?.keep.has('patients')).toBe(false)
    })

    it('refuses a wrong password: nothing backed up or deleted, the attempt is logged', async () => {
      const { service, state, rows } = setup({}, { checkPassword })

      await expect(
        service.resetData('u1', { password: 'wrong', keepPriceList: false }),
      ).rejects.toMatchObject({ status: 403, code: 'WRONG_PASSWORD' })

      expect(state.reset).toBeNull()
      expect(rows.size).toBe(0)
      expect(activity.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'data.reset', outcome: 'FAILURE' }),
      )
    })

    it('refuses without a signed-in admin, a password checker, or a backup folder', async () => {
      await expect(
        setup({}, { checkPassword }).service.resetData(null, RIGHT),
      ).rejects.toMatchObject({ status: 401 })
      await expect(setup().service.resetData('u1', RIGHT)).rejects.toMatchObject({
        code: 'WRONG_PASSWORD',
      })
      const noStorage = setup({}, { checkPassword, storage: null })
      await expect(noStorage.service.resetData('u1', RIGHT)).rejects.toMatchObject({
        code: 'BACKUPS_DISABLED',
      })
      expect(noStorage.state.reset).toBeNull()
    })

    it('does not reset when the safety backup fails', async () => {
      const { service, state } = setup(
        {
          snapshot: async () => {
            throw new Error('disk full')
          },
        },
        { checkPassword },
      )

      await expect(service.resetData('u1', RIGHT)).rejects.toThrow('disk full')
      expect(state.reset).toBeNull()
    })

    it('a failing reset is reported and answered with a clear 422 (nothing changed)', async () => {
      const reportError = vi.fn(async () => {})
      const { service } = setup(
        {
          reset: async () => {
            throw new Error('deadlock detected')
          },
        },
        { checkPassword, reportError },
      )

      await expect(service.resetData('u1', RIGHT)).rejects.toMatchObject({
        status: 422,
        code: 'DATA_RESET_FAILED',
      })
      expect(reportError).toHaveBeenCalledWith(expect.any(Error), { job: 'data-reset' })
      expect(service.isRestoring()).toBe(false)
    })

    it('blocks clinic writes from the safety backup to the end of the reset', async () => {
      const seen: boolean[] = []
      const { fakeReader } = await import('../helpers/backups-fakes.js')
      const ref: { isRestoring?: () => boolean } = {}
      const { service } = setup(
        {
          snapshot: async (read) => {
            seen.push(ref.isRestoring?.() ?? false)
            return read(fakeReader())
          },
          reset: async () => {
            seen.push(ref.isRestoring?.() ?? false)
            return { tableCount: 0, rowCount: 0, usersRemoved: 0 }
          },
        },
        { checkPassword },
      )
      ref.isRestoring = service.isRestoring

      await service.resetData('u1', RIGHT)

      expect(seen).toEqual([true, true])
      expect(service.isRestoring()).toBe(false)
    })
  })

  describe('settings', () => {
    it('defaults: app folder, automatic on, keep 30, compressed dump', async () => {
      const { service } = setup()
      await expect(service.getSettings()).resolves.toEqual({
        folder: null,
        fallbackFolder: null,
        autoEnabled: true,
        keepAutomatic: 30,
        autoFormat: 'DUMP',
        defaultFolder: appDir,
        folderState: 'NOT_SET',
        fallbackFolderState: 'NOT_SET',
        canEdit: true,
        updatedAt: null,
        lastSuccessAt: null,
      })
    })

    it('reports the last successful backup and when the settings were saved', async () => {
      const { service } = setup()
      await service.updateSettings(SETTINGS)
      const backup = await service.create('SQL', null)

      await expect(service.getSettings()).resolves.toMatchObject({
        updatedAt: AT.toISOString(),
        lastSuccessAt: backup.startedAt,
      })
    })

    it('creates a new chosen folder, saves, and reports both folders as OK', async () => {
      const { service, state } = setup()
      const folder = path.join(root, 'new', 'backups')
      const fallbackFolder = path.join(root, 'fallback')

      const saved = await service.updateSettings({ ...SETTINGS, folder, fallbackFolder })

      expect(saved).toMatchObject({ folder, folderState: 'OK', fallbackFolderState: 'OK' })
      expect(state.settings).toMatchObject({ folder, fallbackFolder })
      expect(actions()).toEqual(['backup.settings-update'])
    })

    it('saves a folder that cannot be reached yet (drive not connected), marked not found', async () => {
      const { service, state } = setup()
      const blocker = path.join(root, 'file.txt')
      await (await import('node:fs/promises')).writeFile(blocker, 'x')
      const folder = path.join(blocker, 'backups')

      const saved = await service.updateSettings({ ...SETTINGS, folder })

      expect(saved).toMatchObject({ folder, folderState: 'MISSING' })
      expect(state.settings).toMatchObject({ folder })
      // Until it can be reached, backups use the next folder.
      await expect(service.create('SQL', null)).resolves.toMatchObject({
        directory: appDir,
        usedFallback: true,
      })
    })

    it('is read-only outside the desktop app', async () => {
      const { service } = setup({}, { settingsEditable: false })
      await expect(service.getSettings()).resolves.toMatchObject({ canEdit: false })
      await expect(service.updateSettings(SETTINGS)).rejects.toMatchObject({
        status: 403,
        code: 'BACKUP_SETTINGS_READ_ONLY',
      })
    })

    it('a damaged stored setting falls back to the defaults', async () => {
      const { service, state } = setup()
      state.settings = {
        folder: 'relative/path',
        keepAutomatic: -1,
      } as unknown as BackupSettingsInput
      await expect(service.getSettings()).resolves.toMatchObject({
        folder: null,
        keepAutomatic: 30,
      })
    })
  })

  it('deletes the row and its file', async () => {
    const { service, rows } = setup()
    const backup = await service.create('SQL', 'u1')

    await expect(service.remove(backup.id)).resolves.toEqual({ fileLeftIn: null })

    expect(rows.size).toBe(0)
    expect(await readdir(appDir)).toEqual([])
    await expect(service.remove('missing')).rejects.toMatchObject({ code: 'BACKUP_NOT_FOUND' })
  })

  it('says where the file stays when its drive is not connected', async () => {
    const usb = path.join(root, 'usb')
    await mkdir(usb)
    const { service, state, rows } = setup()
    state.settings = { ...SETTINGS, folder: usb }
    const backup = await service.create('SQL', null)
    await rm(usb, { recursive: true })

    await expect(service.remove(backup.id)).resolves.toEqual({ fileLeftIn: usb })
    expect(rows.size).toBe(0)
  })

  describe('fixes from the audit', () => {
    it('lists backups checking each folder once, never looking in an unreachable one', async () => {
      const local = createLocalBackupStorage(appDir)
      const checked: string[] = []
      const looked: string[] = []
      const storage = {
        ...local,
        checkFolder: async (dir: string) => {
          checked.push(dir)
          return dir === 'X:\\offline' ? ('MISSING' as const) : local.checkFolder(dir)
        },
        exists: async (dir: string, fileName: string) => {
          looked.push(dir)
          return local.exists(dir, fileName)
        },
      }
      await mkdir(appDir, { recursive: true })
      const { service, rows } = setup({}, { storage })
      for (let i = 1; i <= 4; i += 1) {
        const directory = i % 2 === 0 ? 'X:\\offline' : null
        rows.set(
          `b${i}`,
          record({ id: `b${i}`, status: 'SUCCEEDED', fileName: `f${i}.sql`, directory }),
        )
      }

      const page = await service.list({ page: 1, limit: 20 })

      expect(page.data.every((b) => !b.fileAvailable)).toBe(true)
      expect(checked.sort()).toEqual([appDir, 'X:\\offline'].sort())
      expect(looked).toEqual([appDir, appDir])
    })

    it('failed runs never push good automatic backups out', async () => {
      let failing = false
      const { fakeReader } = await import('../helpers/backups-fakes.js')
      const { service, state, rows } = setup(
        {
          snapshot: async (read) => {
            if (failing) throw new Error('disk full')
            return read(fakeReader())
          },
        },
        { countChangesSince: async () => 1 },
      )
      state.settings = { ...SETTINGS, keepAutomatic: 3 }
      for (let i = 0; i < 3; i += 1) await service.runAutomatic('ON_CLOSE')
      failing = true
      for (let i = 0; i < 5; i += 1) {
        await service.runAutomatic('ON_CLOSE').catch(() => undefined)
      }
      failing = false
      await service.runAutomatic('ON_CLOSE')

      const left = [...rows.values()]
      expect(left.filter((r) => r.status === 'SUCCEEDED')).toHaveLength(3)
      // Failed records are trimmed to the same number, separately.
      expect(left.filter((r) => r.status === 'FAILED')).toHaveLength(3)
    })

    it('never cleans up the safety copy taken before a restore', async () => {
      const { service, state, rows } = setup({}, { countChangesSince: async () => 1 })
      state.settings = { ...SETTINGS, keepAutomatic: 3 }
      const backup = await service.create('SQL', null)
      const { safetyBackup } = await service.restore(backup.id, null)
      for (let i = 0; i < 6; i += 1) await service.runAutomatic('ON_CLOSE')

      expect(rows.has(safetyBackup.id)).toBe(true)
      expect(await readdir(appDir)).toContain(safetyBackup.fileName)
    })

    it('an update about to install forces the closing backup even with no changes', async () => {
      const { service } = setup({}, { countChangesSince: async () => 0 })
      await service.create('SQL', null)

      await expect(service.runAutomatic('ON_CLOSE')).resolves.toMatchObject({ status: 'SKIPPED' })
      await expect(service.runAutomatic('ON_CLOSE', { force: true })).resolves.toMatchObject({
        status: 'CREATED',
        backup: { trigger: 'ON_CLOSE' },
      })
    })

    it('flags a restore in progress from the safety backup to the end', async () => {
      const seen: boolean[] = []
      const { fakeReader } = await import('../helpers/backups-fakes.js')
      // The fakes look at the service they belong to (created just below).
      const ref: { isRestoring?: () => boolean } = {}
      const { service } = setup({
        snapshot: async (read) => {
          seen.push(ref.isRestoring?.() ?? false)
          return read(fakeReader())
        },
        restore: async () => {
          seen.push(ref.isRestoring?.() ?? false)
          return { tableCount: 0, rowCount: 0 }
        },
      })
      ref.isRestoring = service.isRestoring
      const backup = await service.create('SQL', null)

      await service.restore(backup.id, null)

      expect(seen).toEqual([false, true, true]) // the backup, the safety copy, the restore
      expect(service.isRestoring()).toBe(false)
    })

    it('marks backups left running by a stopped app as interrupted at start-up', async () => {
      const failRunning = vi.fn(async () => 2)
      const { service } = setup({ failRunning })
      await expect(service.failInterrupted()).resolves.toBe(2)
      expect(failRunning).toHaveBeenCalledWith(expect.stringContaining('Interrupted'))
    })

    it('download links: single use, for that backup only, and expire after a minute', async () => {
      let clock = AT.getTime()
      const { service } = setup({}, { now: () => new Date(clock) })
      const backup = await service.create('JSON', null)
      const tokenOf = (p: string) => new URL(p, 'http://x').searchParams.get('token')!

      const link = await service.createDownloadLink(backup.id)
      expect(link.path).toMatch(new RegExp(`^/backups/${backup.id}/file\\?token=[0-9a-f]{48}$`))
      const file = await service.openDownloadByToken(backup.id, tokenOf(link.path))
      const closed = once(file.stream, 'close')
      file.stream.destroy()
      await closed
      await expect(
        service.openDownloadByToken(backup.id, tokenOf(link.path)),
      ).rejects.toMatchObject({ code: 'DOWNLOAD_LINK_EXPIRED' })

      const other = await service.createDownloadLink(backup.id)
      await expect(
        service.openDownloadByToken('another-id', tokenOf(other.path)),
      ).rejects.toMatchObject({
        code: 'DOWNLOAD_LINK_EXPIRED',
      })

      const late = await service.createDownloadLink(backup.id)
      clock += 61_000
      await expect(
        service.openDownloadByToken(backup.id, tokenOf(late.path)),
      ).rejects.toMatchObject({
        code: 'DOWNLOAD_LINK_EXPIRED',
      })
    })
  })
})

describe('local backup storage', () => {
  it('refuses file names that could leave the folder, and relative folders', async () => {
    const storage = createLocalBackupStorage(os.tmpdir())
    await expect(storage.exists(os.tmpdir(), '../secrets.json')).rejects.toThrow(
      'Invalid backup file name',
    )
    await expect(storage.exists(os.tmpdir(), 'a/b.json')).rejects.toThrow(
      'Invalid backup file name',
    )
    await expect(storage.exists('relative', 'a.json')).rejects.toThrow('absolute')
    await expect(storage.checkFolder('relative')).resolves.toBe('MISSING')
  })
})
