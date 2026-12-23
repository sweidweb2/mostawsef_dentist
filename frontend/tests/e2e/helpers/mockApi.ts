import type { Page, Route } from '@playwright/test'

/**
 * Fake backend for web e2e: intercepts `/api/v1/auth/*` in the browser so flows run with
 * the Vite dev server only (no API, no database). Shapes match the real API.
 */

export const OWNER = {
  email: 'owner@clinic.test',
  password: 'correct-horse-battery',
  user: {
    id: 'u_owner',
    email: 'owner@clinic.test',
    role: 'SUPER',
    profile: { firstName: 'Sara', lastName: 'Haddad', displayName: null },
  },
}

/** The body carries only the access token; the real API sets the refresh token as an httpOnly cookie. */
const TOKENS = { accessToken: 'e2e-access' }

type MockAuthOptions = {
  /** Hold the logout response until `releaseLogout()` is called. */
  holdLogout?: boolean
}

export async function mockAuthApi(page: Page, options: MockAuthOptions = {}) {
  /** `logout` / `refresh`: the CSRF header each call carried. */
  const calls = { login: 0, logout: [] as string[], refresh: [] as string[] }
  let releaseLogout: () => void = () => {}
  const logoutReleased = new Promise<void>((resolve) => (releaseLogout = resolve))

  await page.route('**/api/v1/auth/login', async (route: Route) => {
    calls.login += 1
    const body = route.request().postDataJSON() as { email: string; password: string }
    if (body.email === OWNER.email && body.password === OWNER.password) {
      await route.fulfill({ json: { user: OWNER.user, tokens: TOKENS } })
    } else {
      await route.fulfill({
        status: 401,
        json: { code: 'UNAUTHORIZED', message: 'Invalid email or password' },
      })
    }
  })

  await page.route('**/api/v1/auth/logout', async (route: Route) => {
    calls.logout.push((await route.request().headerValue('x-requested-with')) ?? '')
    if (options.holdLogout) await logoutReleased
    await route.fulfill({ status: 204, body: '' })
  })

  await page.route('**/api/v1/auth/refresh', async (route: Route) => {
    calls.refresh.push((await route.request().headerValue('x-requested-with')) ?? '')
    await route.fulfill({ json: { accessToken: 'e2e-access-renewed' } })
  })

  return { calls, releaseLogout }
}

/** Sign in through the real form. */
export async function signIn(page: Page, email = OWNER.email, password = OWNER.password) {
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}
