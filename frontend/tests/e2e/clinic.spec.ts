import { expect, test } from '@playwright/test'

/** Public clinic area: opens from sign-in without an account; bottom navbar between pages. */
test.describe('clinic: public area', () => {
  test('"Enter clinic" on sign-in opens Appointments', async ({ page }) => {
    await page.goto('/login')

    await page.getByRole('link', { name: 'Enter clinic' }).click()

    await expect(page).toHaveURL(/\/clinic\/appointments$/)
    await expect(page.getByRole('heading', { name: 'Appointments' })).toBeVisible()
  })

  test('the bottom navbar has Appointments, Patients, Accounting, Works, Analytics and Settings', async ({
    page,
  }) => {
    await page.goto('/clinic')

    const nav = page.getByRole('navigation', { name: 'Clinic' })
    await expect(nav.getByRole('link')).toHaveText([
      'Appointments',
      'Patients',
      'Accounting',
      'Works',
      'Analytics',
      'Settings',
    ])

    // Pinned to the bottom of the window.
    const box = await nav.boundingBox()
    const viewport = page.viewportSize()
    expect(box && viewport && Math.round(box.y + box.height)).toBe(viewport?.height)

    await nav.getByRole('link', { name: 'Accounting' }).click()
    await expect(page).toHaveURL(/\/clinic\/accounting$/)
    await expect(page.getByRole('heading', { name: 'Accounting' })).toBeVisible()

    await nav.getByRole('link', { name: 'Works' }).click()
    await expect(page).toHaveURL(/\/clinic\/works$/)
    await expect(page.getByRole('heading', { name: 'Manage works' })).toBeVisible()

    await nav.getByRole('link', { name: 'Analytics' }).click()
    await expect(page).toHaveURL(/\/clinic\/analytics$/)
    await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible()

    await nav.getByRole('link', { name: 'Settings' }).click()
    await expect(page).toHaveURL(/\/clinic\/settings$/)
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await expect(nav.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  test('clinic pages open directly without signing in', async ({ page }) => {
    await page.goto('/clinic/settings')

    await expect(page).toHaveURL(/\/clinic\/settings$/)
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  })

  test('has no top bar; Settings links back to sign-in', async ({ page }) => {
    await page.goto('/clinic')
    await expect(page.locator('header')).toHaveCount(0)

    await page
      .getByRole('navigation', { name: 'Clinic' })
      .getByRole('link', { name: 'Settings' })
      .click()

    await page.getByRole('link', { name: 'Sign in' }).click()

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })
})
