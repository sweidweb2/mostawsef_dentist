import { expect, test } from '@playwright/test'

import { mockAuthApi, signIn } from './helpers/mockApi'

/** Sign-in page + route guards. */
test.describe('auth: sign-in & guards', () => {
  test('the app opens on sign-in, without errors', async ({ page }) => {
    const errors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    page.on('pageerror', (err) => errors.push(err.message))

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
