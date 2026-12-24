import { expect, test } from '@playwright/test'

import {
  mockAuthApi,
  NEW_RECOVERY_CODE,
  OWNER,
  RECOVERY_CODE,
  SETUP_EMAIL,
  signIn,
} from './helpers/mockApi'

/** Sign-in page + route guards. */
test.describe('auth: sign-in & guards', () => {
  test('the app opens on sign-in, without errors', async ({ page }) => {
    const errors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    page.on('pageerror', (err) => errors.push(err.message))
    // Sign-in asks whether the admin account still has to be set up.
    await page.route('**/api/v1/auth/setup', (route) =>
      route.fulfill({ json: { needsSetup: false, email: 'admin@clinic.test' } }),
    )

    await page.goto('/')

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(errors).toEqual([])
  })

  test('there is no register or home page', async ({ page }) => {
    await page.goto('/login')
    await expect(page.getByRole('link', { name: /register/i })).toHaveCount(0)

    await page.goto('/register')
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  })

  test('the portal is protected and remembers where you were going', async ({ page }) => {
    await page.goto('/dashboard')

    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard$/)
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })

  test('signing in opens the dashboard', async ({ page }) => {
    const api = await mockAuthApi(page)
    await page.goto('/login')

    await signIn(page)

    await expect(page).toHaveURL(/\/dashboard$/)
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
    expect(api.calls.login).toBe(1)
  })

  test('no token is ever stored where page scripts can read it', async ({ page }) => {
    await mockAuthApi(page)
    await page.goto('/login')
    await signIn(page)
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()

    // localStorage remembers who is signed in, never a token (the refresh token is an
    // httpOnly cookie, the access token lives in memory only).
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }))
    expect(stored).toContain('owner@clinic.test')
    expect(stored).not.toContain('e2e-access')
    expect(stored.toLowerCase()).not.toContain('token')
  })

  test('after signing in from a deep link you land where you were going', async ({ page }) => {
    await mockAuthApi(page)
    await page.goto('/dashboard')
    await expect(page).toHaveURL(/\/login\?next=/)

    await signIn(page)

    await expect(page).toHaveURL(/\/dashboard$/)
  })

  test('a crafted ?next to another site is ignored', async ({ page }) => {
    await mockAuthApi(page)
    await page.goto('/login?next=//evil.example')

    await signIn(page)

    await expect(page).toHaveURL(/^http:\/\/[^/]+\/dashboard$/)
  })

  test('wrong credentials show an error and stay on sign-in', async ({ page }) => {
    await mockAuthApi(page)
    await page.goto('/login')

    await signIn(page, 'owner@clinic.test', 'wrong-password')

    await expect(page.getByText('Invalid email or password')).toBeVisible()
    await expect(page).toHaveURL(/\/login$/)
  })

  test('the form validates before calling the server', async ({ page }) => {
    const api = await mockAuthApi(page)
    await page.goto('/login')

    await page.getByRole('button', { name: 'Sign in' }).click()

    await expect(page.getByText('Email is required')).toBeVisible()
    await expect(page.getByText('Password is required')).toBeVisible()
    expect(api.calls.login).toBe(0)
  })

  test('the session survives a reload, and sign-in sends you back to the portal', async ({
    page,
  }) => {
    await mockAuthApi(page)
    await page.goto('/login')
    await signIn(page)
    await expect(page).toHaveURL(/\/dashboard$/)

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()

    await page.goto('/login')
    await expect(page).toHaveURL(/\/dashboard$/)
  })

  test('the eye button shows and hides the password', async ({ page }) => {
    await page.goto('/login')
    const password = page.getByLabel('Password', { exact: true })
    await password.fill('secret')
    await expect(password).toHaveAttribute('type', 'password')

    await page.getByRole('button', { name: 'Show password' }).click()
    await expect(password).toHaveAttribute('type', 'text')
    await expect(password).toHaveValue('secret')

    await page.getByRole('button', { name: 'Hide password' }).click()
    await expect(password).toHaveAttribute('type', 'password')
  })

  test('unknown routes show the 404 page', async ({ page }) => {
    await page.goto('/does-not-exist')
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  })
})

/** First launch (admin password), forgotten password (recovery code), change password. */
test.describe('auth: admin password', () => {
  test('first launch: sign-in leads to setup, which shows a one-time recovery code', async ({
    page,
  }) => {
    const api = await mockAuthApi(page, { needsSetup: true })
    await page.goto('/login')

    await expect(page).toHaveURL(/\/setup$/)
    await expect(page.getByRole('heading', { name: 'Set admin password' })).toBeVisible()
    await expect(page.getByLabel('Email')).toHaveValue(SETUP_EMAIL)

    await page.getByLabel('Password', { exact: true }).fill('chosen-pass')
    await page.getByLabel('Confirm password', { exact: true }).fill('other-pass')
    await page.getByRole('button', { name: 'Create admin account' }).click()
    await expect(page.getByText('The passwords do not match')).toBeVisible()
    expect(api.calls.setup).toHaveLength(0)

    await page.getByLabel('Confirm password', { exact: true }).fill('chosen-pass')
    await page.getByRole('button', { name: 'Create admin account' }).click()

    await expect(page.getByRole('heading', { name: 'Admin account ready' })).toBeVisible()
    await expect(page.getByTestId('recovery-code')).toHaveText(RECOVERY_CODE)
    expect(api.calls.setup).toEqual([{ password: 'chosen-pass' }])

    const proceed = page.getByRole('button', { name: 'Continue' })
    await expect(proceed).toBeDisabled()
    await page.getByRole('checkbox', { name: 'I wrote the recovery code down' }).click()
    await proceed.click()

    await expect(page).toHaveURL(/\/dashboard$/)
  })

  test('once the admin account exists, setup sends to sign-in', async ({ page }) => {
    await mockAuthApi(page)
    await page.goto('/setup')

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })

  test('forgot password: the recovery code sets a new password and gives a new code', async ({
    page,
  }) => {
    const api = await mockAuthApi(page)
    await page.goto('/login')
    await page.getByRole('link', { name: 'Forgot password?' }).click()

    await expect(page.getByRole('heading', { name: 'Reset password' })).toBeVisible()
    await expect(page.getByLabel('Email')).toHaveValue(SETUP_EMAIL)

    await page.getByLabel('Recovery code').fill('WRON-GCOD-EWRO-NGGG')
    await page.getByLabel('New password', { exact: true }).fill('brand-new-pass')
    await page.getByLabel('Confirm new password').fill('brand-new-pass')
    await page.getByRole('button', { name: 'Set new password' }).click()
    await expect(page.getByText('Invalid email or recovery code')).toBeVisible()

    await page.getByLabel('Recovery code').fill(RECOVERY_CODE.toLowerCase())
    await page.getByRole('button', { name: 'Set new password' }).click()

    await expect(page.getByRole('heading', { name: 'Password changed' })).toBeVisible()
    await expect(page.getByTestId('recovery-code')).toHaveText(NEW_RECOVERY_CODE)
    expect(api.calls.recover.at(-1)).toMatchObject({
      email: SETUP_EMAIL,
      newPassword: 'brand-new-pass',
    })
    await page.getByRole('checkbox', { name: 'I wrote the recovery code down' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page).toHaveURL(/\/dashboard$/)
  })

  test('change password from the account menu', async ({ page }) => {
    const api = await mockAuthApi(page)
    await page.goto('/login')
    await signIn(page)
    await expect(page).toHaveURL(/\/dashboard$/)

    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Change password' }).click()
    await expect(page.getByRole('heading', { name: 'Change password' })).toBeVisible()

    await page.getByLabel('Current password').fill('not-it')
    await page.getByLabel('New password', { exact: true }).fill('brand-new-pass')
    await page.getByLabel('Confirm new password').fill('brand-new-pass')
    await page.getByRole('button', { name: 'Change password' }).click()
    await expect(page.getByText('The current password is not correct')).toBeVisible()

    await page.getByLabel('Current password').fill(OWNER.password)
    await page.getByRole('button', { name: 'Change password' }).click()

    await expect(page.getByText('Password changed')).toBeVisible()
    await expect(page.getByLabel('Current password')).toHaveValue('')
    expect(api.calls.changePassword.at(-1)).toEqual({
      currentPassword: OWNER.password,
      newPassword: 'brand-new-pass',
    })
  })
})
