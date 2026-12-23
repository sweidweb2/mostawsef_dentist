import { expect, type Page, test } from '@playwright/test'

import { mockAuthApi, OWNER, signIn } from './helpers/mockApi'

/**
 * SUPER portal · Backups: format choice, create, history, run again, download, delete.
 * The API is faked in the browser.
 */

type FakeBackup = {
  id: string
  format: 'JSON' | 'SQL' | 'DUMP'
  status: 'RUNNING' | 'SUCCEEDED' | 'FAILED'
  fileName: string
  sizeBytes: number | null
  checksum: string | null
  tableCount: number | null
  rowCount: number | null
  schemaVersion: string | null
  error: string | null
  startedAt: string
  finishedAt: string | null
  createdBy: { id: string; email: string } | null
  fileAvailable: boolean
}

const EXT = { JSON: '.json', SQL: '.sql', DUMP: '.sql.gz' } as const

function makeBackup(n: number, format: FakeBackup['format']): FakeBackup {
  return {
    id: `bk_${n}`,
    format,
    status: 'SUCCEEDED',
    fileName: `backup-20261223-10000${n}-abc12${n}${EXT[format]}`,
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

async function mockBackupsApi(page: Page, initial: FakeBackup[] = []) {
  const rows = [...initial]
  const calls = { created: [] as string[], reruns: [] as string[], deleted: [] as string[] }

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
  await page.route(/\/api\/v1\/backups\/bk_\d+\/download$/, (route) =>
    route.fulfill({
      headers: { 'Content-Type': 'application/sql' },
      body: 'BEGIN;\nCOMMIT;\n',
    }),
  )
  await page.route(/\/api\/v1\/backups\/bk_\d+$/, async (route) => {
    const id = route.request().url().split('/').at(-1) ?? ''
    calls.deleted.push(id)
    rows.splice(
      rows.findIndex((row) => row.id === id),
      1,
    )
    await route.fulfill({ status: 204, body: '' })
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
