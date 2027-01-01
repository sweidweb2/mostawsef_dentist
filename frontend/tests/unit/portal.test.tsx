/**
 * App-level flow on the real route table: guards, sign-in, portal sidebar, public clinic area,
 * sign-out spinner, and the navigation top loader.
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TopLoader } from '@/components/feedback/top-loader'
import type { AuthResponse, AuthUser } from '@/services/auth'
import * as authApi from '@/services/auth'
import { useAuthStore } from '@/stores/authStore'

import { createQueryClient } from '../../src/lib/query'
import { routes } from '../../src/routes'

vi.mock('@/services/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/auth')>()),
  login: vi.fn(),
  logout: vi.fn(),
}))

const owner: AuthUser = {
  id: 'u1',
  email: 'owner@clinic.test',
  role: 'SUPER',
  profile: { firstName: 'Sara', lastName: 'Haddad', displayName: null },
}
const tokens = { accessToken: 'access' }

function renderApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  // A fresh cache per test, like a fresh app start.
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

beforeEach(() => {
  useAuthStore.setState({ user: null, tokens: null })
})

afterEach(() => {
  vi.mocked(authApi.login).mockReset()
  vi.mocked(authApi.logout).mockReset()
})

describe('routing guards', () => {
  it('sends anonymous users from the portal to sign-in', async () => {
    const router = renderApp('/dashboard')

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(router.state.location.search).toBe(`?next=${encodeURIComponent('/dashboard')}`)
  })

  it('opens on plain sign-in, with no register link or home page', async () => {
    const router = renderApp('/')

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
    expect(router.state.location.search).toBe('')
    expect(screen.queryByRole('link', { name: /register/i })).not.toBeInTheDocument()
  })

  it('sends signed-in users from / to the dashboard', async () => {
    useAuthStore.setState({ user: owner, tokens })
    const router = renderApp('/')

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/dashboard')
  })

  it('sends signed-in users from sign-in to the dashboard', async () => {
    useAuthStore.setState({ user: owner, tokens })
    const router = renderApp('/login')

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/dashboard')
  })
})

describe('sign in', () => {
  it('signs in and lands on the dashboard', async () => {
    vi.mocked(authApi.login).mockResolvedValue({ user: owner, tokens } satisfies AuthResponse)
    const router = renderApp('/login')
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('Email'), 'owner@clinic.test')
    await user.type(screen.getByLabelText('Password'), 'correct-horse')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/dashboard')
    expect(authApi.login).toHaveBeenCalledWith('owner@clinic.test', 'correct-horse')
  })
})

describe('portal', () => {
  it('shows the sidebar with Dashboard and the user avatar', async () => {
    useAuthStore.setState({ user: owner, tokens })
    renderApp('/dashboard')

    const nav = await screen.findByRole('navigation', { name: 'Main' })
    expect(nav).toHaveTextContent('Dashboard')
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'Account menu' })).toHaveTextContent('SH')
  })

  it('keeps a spinner up while signing out, then returns to sign-in', async () => {
    useAuthStore.setState({ user: owner, tokens })
    const server = deferred<void>()
    vi.mocked(authApi.logout).mockReturnValue(server.promise)
    const router = renderApp('/dashboard')
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Account menu' }))
    const menuItems = await screen.findAllByRole('menuitem')
    expect(menuItems.map((item) => item.textContent)).toEqual(['Change password', 'Sign out'])
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }))

    // Server hasn't answered yet: spinner stays, user is still signed in.
    expect(await screen.findByText('Signing out…')).toBeInTheDocument()
    expect(useAuthStore.getState().user).not.toBeNull()
    expect(authApi.logout).toHaveBeenCalledWith()

    server.resolve()

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByText('Signing out…')).not.toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
    expect(useAuthStore.getState().tokens).toBeNull()
  })

  it('still signs out locally when the server cannot be reached', async () => {
    useAuthStore.setState({ user: owner, tokens })
    vi.mocked(authApi.logout).mockRejectedValue(new Error('offline'))
    renderApp('/dashboard')
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Account menu' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(useAuthStore.getState().user).toBeNull()
  })
})

describe('sign-in password field', () => {
  it('shows and hides the password with the eye button', async () => {
    renderApp('/login')
    const user = userEvent.setup()
    const password = await screen.findByLabelText('Password')
    await user.type(password, 'secret')
    expect(password).toHaveAttribute('type', 'password')

    await user.click(screen.getByRole('button', { name: 'Show password' }))
    expect(password).toHaveAttribute('type', 'text')
    expect(password).toHaveValue('secret')

    await user.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(password).toHaveAttribute('type', 'password')
  })
})

describe('clinic (public)', () => {
  it('opens on Appointments without signing in', async () => {
    const router = renderApp('/clinic')

    // Appointments starts with the doctors; each opens their own calendar.
    expect(await screen.findByRole('heading', { level: 1, name: 'Doctors' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/clinic/appointments')
    const nav = screen.getByRole('navigation', { name: 'Clinic' })
    expect(Array.from(nav.querySelectorAll('a')).map((a) => a.textContent)).toEqual([
      'Appointments',
      'Patients',
      'Accounting',
      'Analytics',
      'Settings',
    ])
  })

  // The Analytics page is a lazy route whose first load under jsdom takes several seconds.
  it('switches pages from the bottom navbar', { timeout: 30_000 }, async () => {
    const router = renderApp('/clinic/appointments')
    const user = userEvent.setup()

    await user.click(await screen.findByRole('link', { name: 'Analytics' }))
    expect(
      await screen.findByRole('heading', { name: 'Analytics' }, { timeout: 20_000 }),
    ).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/clinic/analytics')

    await user.click(screen.getByRole('link', { name: 'Settings' }))
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page')
  })

  it('is reachable from sign-in via "Enter clinic"', async () => {
    const router = renderApp('/login')

    await userEvent.setup().click(await screen.findByRole('link', { name: 'Enter clinic' }))

    // Appointments starts with the doctors; each opens their own calendar.
    expect(await screen.findByRole('heading', { level: 1, name: 'Doctors' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/clinic/appointments')
    expect(authApi.login).not.toHaveBeenCalled()
  })
})

describe('TopLoader', () => {
  it('shows while a slow page loads and disappears when it is done', async () => {
    const page = deferred<null>()
    const router = createMemoryRouter(
      [
        {
          element: (
            <>
              <TopLoader />
              <Outlet />
            </>
          ),
          children: [
            { path: '/', element: <Link to="/slow">Go</Link> },
            { path: '/slow', loader: () => page.promise, element: <h1>Slow page</h1> },
          ],
        },
      ],
      { initialEntries: ['/'] },
    )
    // A fresh cache per test, like a fresh app start.
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await userEvent.setup().click(screen.getByRole('link', { name: 'Go' }))

    expect(await screen.findByRole('progressbar', { name: 'Loading page' })).toBeInTheDocument()

    page.resolve(null)

    expect(await screen.findByRole('heading', { name: 'Slow page' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument())
  })

  it('stays hidden for instant navigations', async () => {
    const router = createMemoryRouter(
      [
        {
          element: (
            <>
              <TopLoader />
              <Outlet />
            </>
          ),
          children: [
            { path: '/', element: <Link to="/fast">Go</Link> },
            { path: '/fast', element: <h1>Fast page</h1> },
          ],
        },
      ],
      { initialEntries: ['/'] },
    )
    // A fresh cache per test, like a fresh app start.
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await userEvent.setup().click(screen.getByRole('link', { name: 'Go' }))

    expect(await screen.findByRole('heading', { name: 'Fast page' })).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 250))
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })
})
