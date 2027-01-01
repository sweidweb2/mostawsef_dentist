import { expect, type Page, test } from '@playwright/test'

import type { Backup, BackupSettings } from '../../src/services/backups'
import { mockAuthApi, OWNER, signIn } from './helpers/mockApi'

/**
 * Backups: SUPER portal (format choice, create, history, why each ran and where it went, run
 * again, download, restore, delete) and the clinic Settings section (folders, automatic rules,
 * the desktop's background mode). The API — and the desktop bridge — are faked in the browser.
 */

type FakeBackup = Backup

const APP_FOLDER = 'C:\\Users\\clinic\\AppData\\Roaming\\mostawsef-dentist\\backups'

const EXT = { JSON: '.json', SQL: '.sql', DUMP: '.sql.gz' } as const

function makeBackup(n: number, format: FakeBackup['format']): FakeBackup {
  return {
    id: `bk_${n}`,
    format,
    status: 'SUCCEEDED',
    trigger: 'MANUAL',
    fileName: `backup-20261223-10000${n}-abc12${n}${EXT[format]}`,
    directory: APP_FOLDER,
    usedFallback: false,
    sizeBytes: 48_640,
    checksum: 'a'.repeat(64),
    tableCount: 13,
    rowCount: 117,
    schemaVersion: '20261223000100_backups',
    error: null,
    startedAt: new Date(Date.UTC(2026, 11, 23, 10, 0, n)).toISOString(),
    finishedAt: new Date(Date.UTC(2026, 11, 23, 10, 0, n, 400)).toISOString(),
    createdBy: { id: OWNER.user.id, email: OWNER.email },
    fileAvailable: true,
  }
}

type MockOptions = {
  /** What `/backup-settings` answers on the portal page (default: all fine). */
  settings?: Partial<BackupSettings>
  /** The folder a delete reports as still holding the file (drive not connected). */
  fileLeftIn?: string | null
}

const settingsOf = (overrides: Partial<BackupSettings> = {}): BackupSettings => ({
  folder: null,
  fallbackFolder: null,
  autoEnabled: true,
  keepAutomatic: 30,
  autoFormat: 'DUMP',
  defaultFolder: APP_FOLDER,
  folderState: 'NOT_SET',
  fallbackFolderState: 'NOT_SET',
  canEdit: true,
  updatedAt: null,
  lastSuccessAt: null,
  ...overrides,
})

async function mockBackupsApi(page: Page, initial: FakeBackup[] = [], options: MockOptions = {}) {
  const rows = [...initial]
  const calls = {
    created: [] as string[],
    reruns: [] as string[],
    deleted: [] as string[],
    restored: [] as { id: string; body: unknown }[],
    resets: [] as unknown[],
    lists: [] as URLSearchParams[],
  }

  await page.route(
    (url) => url.pathname.endsWith('/api/v1/backups'),
    async (route) => {
      if (route.request().method() === 'POST') {
        const { format } = route.request().postDataJSON() as { format: FakeBackup['format'] }
        calls.created.push(format)
        const backup = makeBackup(rows.length + 1, format)
        rows.unshift(backup)
        await route.fulfill({ status: 201, json: backup })
        return
      }
      calls.lists.push(new URL(route.request().url()).searchParams)
      await route.fulfill({
        json: { data: rows, meta: { page: 1, limit: 20, total: rows.length } },
      })
    },
  )
  await page.route('**/api/v1/backups/stats', (route) => {
    const ok = rows.filter((row) => row.status === 'SUCCEEDED')
    return route.fulfill({
      json: {
        total: rows.length,
        succeeded: ok.length,
        failed: rows.length - ok.length,
        lastSuccessAt: ok[0]?.startedAt ?? null,
        totalSizeBytes: ok.reduce((sum, row) => sum + (row.sizeBytes ?? 0), 0),
      },
    })
  })
  await page.route(/\/api\/v1\/backups\/bk_\d+\/rerun$/, async (route) => {
    const id = route.request().url().split('/').at(-2) ?? ''
    calls.reruns.push(id)
    const source = rows.find((row) => row.id === id)
    const backup = makeBackup(rows.length + 1, source?.format ?? 'SQL')
    rows.unshift(backup)
    await route.fulfill({ status: 201, json: backup })
  })
  await page.route(/\/api\/v1\/backups\/bk_\d+\/restore$/, async (route) => {
    const id = route.request().url().split('/').at(-2) ?? ''
    calls.restored.push({ id, body: route.request().postDataJSON() })
    const safety: FakeBackup = {
      ...makeBackup(rows.length + 1, 'DUMP'),
      trigger: 'BEFORE_RESTORE',
    }
    rows.unshift(safety)
    await route.fulfill({
      json: { backupId: id, safetyBackup: safety, tableCount: 9, rowCount: 117 },
    })
  })
  // Reset: the fake admin's password is "password1".
  await page.route('**/api/v1/backups/reset', async (route) => {
    const body = route.request().postDataJSON() as { password: string }
    calls.resets.push(body)
    if (body.password !== 'password1') {
      await route.fulfill({
        status: 403,
        json: { code: 'WRONG_PASSWORD', message: 'The password is not correct' },
      })
      return
    }
    const safety: FakeBackup = {
      ...makeBackup(rows.length + 1, 'DUMP'),
      trigger: 'BEFORE_RESET',
    }
    rows.unshift(safety)
    await route.fulfill({
      json: { safetyBackup: safety, tableCount: 12, rowCount: 240, usersRemoved: 1 },
    })
  })
  // Download = a single-use link, then the browser opens the file itself (streamed to disk).
  await page.route(/\/api\/v1\/backups\/bk_\d+\/download-link$/, async (route) => {
    const id = route.request().url().split('/').at(-2) ?? ''
    await route.fulfill({
      status: 201,
      json: { path: `/backups/${id}/file?token=t0k3n`, expiresAt: '2026-12-24T10:01:00.000Z' },
    })
  })
  await page.route(/\/api\/v1\/backups\/bk_\d+\/file\?token=t0k3n$/, async (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-2)
    const row = rows.find((r) => r.id === id)
    await route.fulfill({
      headers: {
        'Content-Type': 'application/sql',
        'Content-Disposition': `attachment; filename="${row?.fileName ?? 'backup.sql'}"`,
      },
      body: 'BEGIN;\nCOMMIT;\n',
    })
  })
  await page.route('**/api/v1/backup-settings', (route) =>
    route.fulfill({ json: settingsOf(options.settings) }),
  )
  await page.route(/\/api\/v1\/backups\/bk_\d+$/, async (route) => {
    const id = route.request().url().split('/').at(-1) ?? ''
    calls.deleted.push(id)
    rows.splice(
      rows.findIndex((row) => row.id === id),
      1,
    )
    await route.fulfill({ json: { fileLeftIn: options.fileLeftIn ?? null } })
  })

  return calls
}

async function openBackups(page: Page) {
  await page.goto('/login')
  await signIn(page)
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Backups' })
    .click()
  await expect(page.getByRole('heading', { level: 1, name: 'Backups' })).toBeVisible()
}

test.describe('backups', () => {
  test('warns when there is no backup yet and shows the empty history', async ({ page }) => {
    await mockAuthApi(page)
    await mockBackupsApi(page)
    await openBackups(page)

    await expect(page.getByText('No backup has been taken yet')).toBeVisible()
    await expect(page.getByRole('table', { name: 'Backups' })).toContainText('No backups yet')
  })

  test('offers JSON, SQL and Dump, and creates a backup in the chosen format', async ({ page }) => {
    await mockAuthApi(page)
    const calls = await mockBackupsApi(page)
    await openBackups(page)

    await page.getByRole('button', { name: 'New backup' }).click()
    const dialog = page.getByRole('dialog', { name: 'New backup' })
    const formats = dialog.getByRole('radiogroup', { name: 'Backup format' })
    await expect(formats.getByRole('radio')).toHaveCount(3)
    await expect(formats.getByRole('radio', { name: /^Dump \(compressed\)/ })).toBeChecked()

    await formats.getByRole('radio', { name: /^SQL/ }).click()
    const saved = page.waitForEvent('download')
    await dialog.getByRole('button', { name: 'Create backup' }).click()

    await expect(dialog).toBeHidden()
    expect(calls.created).toEqual(['SQL'])
    // The new file is handed to the browser right away (desktop: the "Save As" window).
    expect((await saved).suggestedFilename()).toMatch(/\.sql$/)
    await expect(page.getByText('Backup created')).toBeVisible()
    const table = page.getByRole('table', { name: 'Backups' })
    await expect(table.locator('tbody tr')).toHaveCount(1)
    await expect(table).toContainText('.sql')
    await expect(table).toContainText('Succeeded')
    await expect(table).toContainText('Tables: 13 · Rows: 117')
    await expect(page.getByText('No backup has been taken yet')).toBeHidden()
    await expect(page.getByRole('region', { name: 'Backup summary' })).toContainText('Successful1')
  })

  test('runs a backup again with the same format, downloads and deletes', async ({ page }) => {
    await mockAuthApi(page)
    const first = makeBackup(1, 'JSON')
    const calls = await mockBackupsApi(page, [first])
    await openBackups(page)

    const table = page.getByRole('table', { name: 'Backups' })
    const rerunSaved = page.waitForEvent('download')
    await page.getByRole('button', { name: `Run ${first.fileName} again` }).click()
    await expect(table.locator('tbody tr')).toHaveCount(2)
    expect(calls.reruns).toEqual(['bk_1'])
    await expect(table.locator('tbody tr').first()).toContainText('.json')
    const rerunFile = (await rerunSaved).suggestedFilename()
    expect(rerunFile).toMatch(/\.json$/)
    expect(rerunFile).not.toBe(first.fileName)

    const downloadEvent = page.waitForEvent('download')
    await page.getByRole('button', { name: `Download ${first.fileName}` }).click()
    expect((await downloadEvent).suggestedFilename()).toBe(first.fileName)

    await page.getByRole('button', { name: `Delete ${first.fileName}` }).click()
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toContainText(first.fileName)
    await confirm.getByRole('button', { name: 'Delete backup' }).click()
    await expect(confirm).toBeHidden()
    expect(calls.deleted).toEqual(['bk_1'])
    await expect(table.locator('tbody tr')).toHaveCount(1)
  })

  test('keeps failed runs in the history with their reason, without a download', async ({
    page,
  }) => {
    await mockAuthApi(page)
    const failed: FakeBackup = {
      ...makeBackup(1, 'DUMP'),
      status: 'FAILED',
      sizeBytes: null,
      tableCount: null,
      rowCount: null,
      fileAvailable: false,
      error: 'Interrupted: the app stopped before the backup finished',
    }
    await mockBackupsApi(page, [failed])
    await openBackups(page)

    const table = page.getByRole('table', { name: 'Backups' })
    await expect(table).toContainText('Failed')
    await expect(table).toContainText('Interrupted')
    await expect(page.getByRole('button', { name: `Download ${failed.fileName}` })).toBeDisabled()
  })
})

test.describe('backups: why, where, restore', () => {
  test('shows why each backup ran, its folder, and a fallback warning', async ({ page }) => {
    await mockAuthApi(page)
    const calls = await mockBackupsApi(page, [
      {
        ...makeBackup(2, 'DUMP'),
        trigger: 'ON_CLOSE',
        directory: 'D:\\Backups',
        usedFallback: true,
      },
      makeBackup(1, 'SQL'),
    ])
    await openBackups(page)

    const rows = page.getByRole('table', { name: 'Backups' }).locator('tbody tr')
    await expect(rows.first()).toContainText('Automatic · on close')
    await expect(rows.first()).toContainText('D:\\Backups')
    await expect(rows.first()).toContainText('Saved to a fallback folder')
    await expect(rows.last()).toContainText('Manual')

    await page.getByRole('combobox', { name: 'Why' }).click()
    await page.getByRole('option', { name: 'Automatic · on close' }).click()
    await expect.poll(() => calls.lists.at(-1)?.get('trigger')).toBe('ON_CLOSE')
  })

  test('restores only after typing RESTORE, and reports the safety copy', async ({ page }) => {
    await mockAuthApi(page)
    const first = makeBackup(1, 'JSON')
    const calls = await mockBackupsApi(page, [first])
    await openBackups(page)

    await page.getByRole('button', { name: `Restore ${first.fileName}` }).click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toContainText('Restore this backup?')
    await expect(dialog).toContainText('A safety backup of the current data is taken first')
    const confirm = dialog.getByRole('button', { name: 'Restore backup' })
    await expect(confirm).toBeDisabled()

    await dialog.getByLabel('Type RESTORE to confirm').fill('restore')
    await confirm.click()

    await expect(dialog).toBeHidden()
    expect(calls.restored).toEqual([{ id: 'bk_1', body: { confirm: true } }])
    await expect(page.getByText('Backup restored')).toBeVisible()
    await expect(
      page.getByRole('table', { name: 'Backups' }).locator('tbody tr').first(),
    ).toContainText('Safety copy · before restore')
  })

  test('cannot restore a backup whose file is gone', async ({ page }) => {
    await mockAuthApi(page)
    const gone = { ...makeBackup(1, 'SQL'), fileAvailable: false }
    await mockBackupsApi(page, [gone])
    await openBackups(page)

    await expect(page.getByRole('button', { name: `Restore ${gone.fileName}` })).toBeDisabled()
    await expect(page.getByRole('table', { name: 'Backups' })).toContainText('File not found')
  })
})

test.describe('backups: reset all data', () => {
  test('resets only with the password and RESET typed, then reports the safety copy', async ({
    page,
  }) => {
    await mockAuthApi(page)
    const calls = await mockBackupsApi(page, [makeBackup(1, 'SQL')])
    await openBackups(page)

    await page.getByRole('button', { name: 'Reset all data' }).click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toContainText('Reset all data?')
    await expect(dialog).toContainText('A safety backup of the current data is taken first')
    const keep = dialog.getByRole('checkbox', { name: 'Keep the price list (work categories)' })
    await expect(keep).toBeChecked()
    const confirm = dialog.getByRole('button', { name: 'Reset all data' })
    await expect(confirm).toBeDisabled()

    await dialog.getByLabel('Type RESET to confirm').fill('reset')
    await expect(confirm).toBeDisabled() // no password yet

    // A wrong password: refused, the dialog stays open.
    await dialog.getByLabel('Your password').fill('wrong')
    await confirm.click()
    await expect(page.getByText('The password is not correct')).toBeVisible()
    await expect(dialog).toBeVisible()

    await dialog.getByLabel('Your password').fill('password1')
    await keep.click()
    await confirm.click()

    await expect(dialog).toBeHidden()
    expect(calls.resets).toEqual([
      { password: 'wrong', keepPriceList: true },
      { password: 'password1', keepPriceList: false },
    ])
    await expect(page.getByText('All data was reset')).toBeVisible()
    await expect(
      page.getByRole('table', { name: 'Backups' }).locator('tbody tr').first(),
    ).toContainText('Safety copy · before data reset')
  })
})

/** Clinic Settings → Backups. `desktop` fakes the Electron bridge (window.desktop). */
async function openClinicSettings(
  page: Page,
  settings: Partial<BackupSettings> = {},
  desktop = false,
) {
  let current: BackupSettings = {
    folder: null,
    fallbackFolder: null,
    autoEnabled: true,
    keepAutomatic: 30,
    autoFormat: 'DUMP',
    defaultFolder: APP_FOLDER,
    folderState: 'NOT_SET',
    fallbackFolderState: 'NOT_SET',
    canEdit: true,
    updatedAt: null,
    lastSuccessAt: new Date().toISOString(),
    ...settings,
  }
  const saved: unknown[] = []

  // The rest of the Settings page: empty lists.
  await page.route('**/api/v1/**', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { data: [], meta: { page: 1, limit: 100, total: 0 } } })
      : route.fallback(),
  )
  await page.route('**/api/v1/backup-settings', async (route) => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON() as BackupSettings
      saved.push(body)
      // A path containing "USB" plays an unplugged drive.
      const stateOf = (dir: string | null) =>
        !dir ? 'NOT_SET' : dir.includes('USB') ? 'MISSING' : 'OK'
      current = {
        ...current,
        ...body,
        folderState: stateOf(body.folder),
        fallbackFolderState: stateOf(body.fallbackFolder),
      }
    }
    await route.fulfill({ json: current })
  })

  if (desktop) {
    await page.addInitScript(() => {
      const prefs = { runInBackground: false, startWithWindows: false }
      const calls: unknown[] = []
      Object.assign(window, {
        __desktopCalls: calls,
        desktop: {
          isDesktop: true,
          platform: 'win32',
          pickFolder: async () => 'E:\\ClinicBackups',
          preferences: {
            get: async () => ({ ...prefs }),
            set: async (patch: Partial<typeof prefs>) => {
              calls.push(patch)
              Object.assign(prefs, patch)
              return { ...prefs }
            },
          },
        },
      })
    })
  }

  await page.goto('/clinic/settings?section=backups')
  const section = page.getByRole('form', { name: 'Backups' })
  await expect(section).toBeVisible()
  return { section, saved }
}

test.describe('clinic settings: backups', () => {
  test('shows the defaults and saves a typed folder with its fallback', async ({ page }) => {
    const { section, saved } = await openClinicSettings(page)

    await expect(page.getByText(`Last resort, always available: ${APP_FOLDER}`)).toBeVisible()
    await expect(section.getByRole('switch', { name: 'Back up automatically' })).toBeChecked()
    // No desktop bridge in a normal browser: no folder picker.
    await expect(section.getByRole('button', { name: 'Browse…' })).toHaveCount(0)

    await section.getByRole('textbox', { name: 'Backup folder', exact: true }).fill('D:\\Backups')
    await section
      .getByRole('textbox', { name: 'Fallback folder', exact: true })
      .fill('C:\\ClinicBackups')
    await section.getByLabel('Automatic backups to keep').fill('14')
    await section.getByRole('button', { name: 'Save backup settings' }).click()

    await expect(page.getByText('Backup settings saved')).toBeVisible()
    expect(saved).toEqual([
      {
        folder: 'D:\\Backups',
        fallbackFolder: 'C:\\ClinicBackups',
        autoEnabled: true,
        keepAutomatic: 14,
        autoFormat: 'DUMP',
      },
    ])
    await expect(section.getByText('Available', { exact: true })).toHaveCount(2)
  })

  test('validates the number to keep and a fallback without a folder', async ({ page }) => {
    const { section, saved } = await openClinicSettings(page)

    await section.getByLabel('Automatic backups to keep').fill('1')
    await section
      .getByRole('textbox', { name: 'Fallback folder', exact: true })
      .fill('C:\\ClinicBackups')
    await section.getByRole('button', { name: 'Save backup settings' }).click()

    await expect(section.getByText('Enter a number from 3 to 365')).toBeVisible()
    await expect(section.getByText('Choose the backup folder first')).toBeVisible()
    expect(saved).toEqual([])
  })

  test('warns when the chosen folder is not reachable (drive unplugged)', async ({ page }) => {
    const { section } = await openClinicSettings(page, {
      folder: 'E:\\USB\\Backups',
      folderState: 'MISSING',
      fallbackFolder: 'C:\\ClinicBackups',
      fallbackFolderState: 'OK',
    })

    await expect(section.getByText('Not found: backups go to the next folder')).toBeVisible()
    await expect(section.getByText('Available', { exact: true })).toBeVisible()
  })

  test('is read-only where folders cannot be chosen (server deployment)', async ({ page }) => {
    const { section } = await openClinicSettings(page, { canEdit: false })

    await expect(
      section.getByText('Backup folders can only be changed in the desktop app.'),
    ).toBeVisible()
    await expect(
      section.getByRole('textbox', { name: 'Backup folder', exact: true }),
    ).toBeDisabled()
    await expect(section.getByRole('button', { name: 'Save backup settings' })).toHaveCount(0)
  })

  test('desktop: picks a folder with Browse and toggles the background mode', async ({ page }) => {
    const { section } = await openClinicSettings(page, {}, true)

    await section.getByRole('button', { name: 'Browse…' }).first().click()
    await expect(section.getByRole('textbox', { name: 'Backup folder', exact: true })).toHaveValue(
      'E:\\ClinicBackups',
    )

    const background = page.getByRole('region', { name: 'This computer' })
    const tray = background.getByRole('switch', { name: 'Keep running in the background' })
    await expect(tray).not.toBeChecked()
    await tray.click()
    await expect(tray).toBeChecked()
    await background.getByRole('switch', { name: 'Start with Windows' }).click()

    expect(
      await page.evaluate(
        () => (window as unknown as { __desktopCalls: unknown[] }).__desktopCalls,
      ),
    ).toEqual([{ runInBackground: true }, { startWithWindows: true }])
  })
})

test.describe('backups: audit fixes', () => {
  test('portal warns when automatic backups are off or the folder is unreachable', async ({
    page,
  }) => {
    await mockAuthApi(page)
    await mockBackupsApi(page, [makeBackup(1, 'SQL')], {
      settings: {
        autoEnabled: false,
        updatedAt: '2026-12-23T09:00:00.000Z',
        folder: 'E:\\USB',
        folderState: 'MISSING',
      },
    })
    await openBackups(page)

    await expect(page.getByText('Automatic backups are turned off')).toBeVisible()
    await expect(page.getByText(/Turned off in the clinic Settings/)).toBeVisible()
    await expect(page.getByText("The backup folder can't be reached")).toBeVisible()
    await expect(page.getByText(/the app's own folder on this computer/)).toBeVisible()
  })

  test('deleting a backup on an unplugged drive says the file stays there', async ({ page }) => {
    await mockAuthApi(page)
    const onUsb = { ...makeBackup(1, 'SQL'), directory: 'E:\\USB', fileAvailable: false }
    await mockBackupsApi(page, [onUsb], { fileLeftIn: 'E:\\USB' })
    await openBackups(page)

    await page.getByRole('button', { name: `Delete ${onUsb.fileName}` }).click()
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toContainText('only the record is deleted')
    await confirm.getByRole('button', { name: 'Delete backup' }).click()

    await expect(page.getByText('Backup record deleted, but not its file')).toBeVisible()
    await expect(page.getByText(/The file is still in E:\\USB/)).toBeVisible()
  })

  test('clinic Settings warns when there has been no backup for a week', async ({ page }) => {
    const { section } = await openClinicSettings(page, {
      lastSuccessAt: '2026-01-01T09:00:00.000Z',
    })
    await expect(section.getByText('No backup in the last 7 days')).toBeVisible()
  })

  test('clinic Settings: a folder on an unplugged drive is saved, with a warning', async ({
    page,
  }) => {
    const { section, saved } = await openClinicSettings(page)

    await section.getByRole('textbox', { name: 'Backup folder', exact: true }).fill('E:\\USB')
    await section.getByRole('button', { name: 'Save backup settings' }).click()

    await expect(page.getByText(/The backup folder can’t be reached right now/)).toBeVisible()
    expect(saved).toHaveLength(1)
    await expect(section.getByText('Not found: backups go to the next folder')).toBeVisible()
  })
})
