import { expect, type Page, test } from '@playwright/test'

import type { DesktopUpdateStatus } from '../../src/lib/desktop'
import { mockAuthApi, signIn } from './helpers/mockApi'

/**
 * SUPER portal → Settings → App updates. The desktop bridge (`window.desktop.updates`) is
 * faked in the browser: `scenario` decides what a check finds.
 */

type Scenario = 'up-to-date' | 'new-version' | 'offline'

async function fakeDesktop(page: Page, scenario: Scenario | null) {
  if (scenario === null) return // a normal browser: no bridge
  await page.addInitScript((found: Scenario) => {
    const status: DesktopUpdateStatus = {
      currentVersion: '0.1.2',
      lastCheckedAt: null,
      lastCheckManual: false,
      state: { kind: 'idle' },
    }
    const calls = { check: 0, install: 0 }
    const copy = () => JSON.parse(JSON.stringify(status)) as DesktopUpdateStatus
    Object.assign(window, {
      __updateCalls: calls,
      desktop: {
        isDesktop: true,
        platform: 'win32',
        updates: {
          status: async () => copy(),
          check: async () => {
            calls.check += 1
            status.lastCheckedAt = '2026-12-25T10:30:00.000Z'
            status.lastCheckManual = true
            status.state =
              found === 'up-to-date'
                ? { kind: 'up-to-date' }
                : found === 'offline'
                  ? { kind: 'error', message: 'net::ERR_INTERNET_DISCONNECTED' }
                  : { kind: 'downloading', version: '0.1.3', percent: 40 }
            // The download finishes a moment later (seen through the page's polling).
            if (found === 'new-version') {
              setTimeout(() => (status.state = { kind: 'ready', version: '0.1.3' }), 1500)
            }
            return copy()
          },
          install: async () => {
            calls.install += 1
            if (status.state.kind !== 'ready') return false
            status.state = { kind: 'installing', version: status.state.version }
            return true
          },
        },
      },
    })
  }, scenario)
}

async function openSettings(page: Page, scenario: Scenario | null) {
  await mockAuthApi(page)
  await fakeDesktop(page, scenario)
  await page.goto('/login')
  await signIn(page)
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Settings' })
    .click()
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
}

const updateCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __updateCalls: object }).__updateCalls)

test.describe('portal settings: app updates', () => {
  test('a normal browser says updates live in the desktop app', async ({ page }) => {
    await openSettings(page, null)
    await expect(page.getByText('Only in the desktop app')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Check for updates' })).toHaveCount(0)
  })

  test('check now: already the latest version, with the time of the check', async ({ page }) => {
    await openSettings(page, 'up-to-date')
    await expect(page.getByTestId('current-version')).toHaveText('0.1.2')
    await expect(page.getByTestId('last-checked')).toHaveText('Not yet')

    await page.getByRole('button', { name: 'Check for updates' }).click()

    await expect(page.getByRole('status').getByText('This is the latest version')).toBeVisible()
    await expect(page.getByTestId('last-checked')).toContainText('from this button')
    await expect(page.getByTestId('last-checked')).not.toHaveText('Not yet')
  })

  test('check now: downloads a new version, then installs it after confirming', async ({
    page,
  }) => {
    await openSettings(page, 'new-version')
    await page.getByRole('button', { name: 'Check for updates' }).click()

    await expect(page.getByText('Downloading version 0.1.3… 40%')).toBeVisible()
    await expect(page.getByRole('progressbar', { name: 'Download' })).toBeVisible()

    const install = page.getByRole('button', { name: 'Install version 0.1.3' })
    await expect(install).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole('button', { name: 'Check for updates' })).toBeDisabled()

    // Cancel first: nothing is installed.
    await install.click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
    expect(await updateCalls(page)).toEqual({ check: 1, install: 0 })

    await install.click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toContainText('opens again by itself')
    await dialog.getByRole('button', { name: 'Install and restart' }).click()

    await expect(page.getByText('Installing version 0.1.3…')).toBeVisible()
    expect(await updateCalls(page)).toEqual({ check: 1, install: 1 })
  })

  test('check now while offline shows the failure and allows another try', async ({ page }) => {
    await openSettings(page, 'offline')
    await page.getByRole('button', { name: 'Check for updates' }).click()

    await expect(page.getByText('The last check failed')).toBeVisible()
    await expect(page.getByText(/ERR_INTERNET_DISCONNECTED/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Check for updates' })).toBeEnabled()
  })
})
