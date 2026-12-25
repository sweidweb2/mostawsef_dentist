import { expect, test } from '@playwright/test'

import { mockAuthApi, signIn } from './helpers/mockApi'

/** Signed-in portal: sidebar, avatar menu, sign-out, navigation top loader. */
test.describe('portal: sidebar, sign-out & top loader', () => {
  test('the sidebar shows Dashboard, the Monitoring pages and the user avatar', async ({
    page,
  }) => {
    await mockAuthApi(page)
    await page.goto('/login')
    await signIn(page)

    const nav = page.getByRole('navigation', { name: 'Main' })
    await expect(nav.getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(nav.getByRole('link')).toHaveText([
      'Dashboard',
      'Activity logs',
      'System errors',
      'Backups',
      'Settings',
    ])
    await expect(page.getByRole('button', { name: 'Account menu' })).toHaveText('SH')
  })

  test('the sidebar collapses and expands with its trigger', async ({ page }) => {
    await mockAuthApi(page)
    await page.goto('/login')
    await signIn(page)

    const sidebar = page.locator('[data-slot="sidebar"]')
    await expect(sidebar).toHaveAttribute('data-state', 'expanded')

    await page.locator('[data-slot="sidebar-trigger"]').click()
    await expect(sidebar).toHaveAttribute('data-state', 'collapsed')

    await page.locator('[data-slot="sidebar-trigger"]').click()
    await expect(sidebar).toHaveAttribute('data-state', 'expanded')
  })

  test('the avatar menu has Change password and Sign out', async ({ page }) => {
    await mockAuthApi(page)
    await page.goto('/login')
    await signIn(page)

    await page.getByRole('button', { name: 'Account menu' }).click()

    await expect(page.getByRole('menuitem')).toHaveText(['Change password', 'Sign out'])
  })

  test('signing out keeps a spinner up until the server answers', async ({ page }) => {
    const api = await mockAuthApi(page, { holdLogout: true })
    await page.goto('/login')
    await signIn(page)
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()

    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Sign out' }).click()

    // The server is still "thinking": spinner stays, we are still in the portal.
    await expect(page.getByText('Signing out…')).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.getByText('Signing out…')).toBeVisible()
    await expect(page).toHaveURL(/\/dashboard$/)
    // One sign-out call, cookie-authenticated (CSRF header set).
    expect(api.calls.logout).toEqual(['fetch'])

    api.releaseLogout()

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByText('Signing out…')).toBeHidden()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })

  test('after signing out the portal is locked again', async ({ page }) => {
    await mockAuthApi(page)
    await page.goto('/login')
    await signIn(page)
    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Sign out' }).click()
    await expect(page).toHaveURL(/\/login$/)

    await page.goto('/dashboard')

    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard$/)
  })

  test('a slow page shows the top loader until it is ready', async ({ page }) => {
    await mockAuthApi(page)
    // Delay the Dashboard page's code (a lazy route) to make the navigation slow.
    await page.route('**/src/features/dashboard/DashboardPage.tsx*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200))
      await route.continue()
    })
    await page.goto('/login')

    await signIn(page)

    const loader = page.getByRole('progressbar', { name: 'Loading page' })
    await expect(loader).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
    await expect(loader).toBeHidden()
  })
})
