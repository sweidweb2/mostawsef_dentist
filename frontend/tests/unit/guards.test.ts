import type { LoaderFunctionArgs } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'

import {
  guestOnlyLoader,
  PORTAL_HOME,
  requireAuthLoader,
  safeNextPath,
} from '@/features/auth/guards'
import type { AuthUser } from '@/services/auth'
import { useAuthStore } from '@/stores/authStore'

const user: AuthUser = { id: 'u1', email: 'owner@clinic.test', role: 'SUPER', profile: null }

function args(url: string): LoaderFunctionArgs {
  return { request: new Request(`http://localhost${url}`), params: {}, context: {} }
}

/** Run a loader and return the redirect target it threw (or null if it let the route render). */
function redirectOf(run: () => unknown): string | null {
  try {
    run()
    return null
  } catch (thrown) {
    if (thrown instanceof Response) return thrown.headers.get('Location')
    throw thrown
  }
}

afterEach(() => {
  useAuthStore.setState({ user: null, tokens: null })
})

describe('safeNextPath', () => {
  it('keeps in-app paths', () => {
    expect(safeNextPath('/dashboard')).toBe('/dashboard')
    expect(safeNextPath('/dashboard?tab=1')).toBe('/dashboard?tab=1')
  })

  it('keeps the hash of an in-app path', () => {
    expect(safeNextPath('/clinic/patients?q=a#top')).toBe('/clinic/patients?q=a#top')
  })

  it.each([
    null,
    undefined,
    '',
    'dashboard',
    '//evil.com',
    '/\\evil.com',
    'https://evil.com',
    // Browsers strip tab / newline / CR from URLs: these would become `//evil.com`.
    '/\t/evil.com',
    '/\n/evil.com',
    '/\r/evil.com',
    '/ /evil.com',
    '/\u0000/evil.com',
  ])('falls back to the portal home for %s', (raw) => {
    expect(safeNextPath(raw)).toBe(PORTAL_HOME)
  })
})

describe('requireAuthLoader', () => {
  it('sends anonymous users to sign-in, remembering where they were going', () => {
    expect(redirectOf(() => requireAuthLoader(args('/dashboard?x=1')))).toBe(
      `/login?next=${encodeURIComponent('/dashboard?x=1')}`,
    )
  })

  it('sends anonymous users at the root to plain sign-in', () => {
    expect(redirectOf(() => requireAuthLoader(args('/')))).toBe('/login')
  })

  it('lets signed-in users through', () => {
    useAuthStore.setState({ user })
    expect(redirectOf(() => requireAuthLoader(args('/dashboard')))).toBeNull()
  })
})

describe('guestOnlyLoader', () => {
  it('shows sign-in to anonymous users', () => {
    expect(redirectOf(() => guestOnlyLoader(args('/login')))).toBeNull()
  })

  it('sends signed-in users to the portal (or a safe ?next)', () => {
    useAuthStore.setState({ user })
    expect(redirectOf(() => guestOnlyLoader(args('/login')))).toBe(PORTAL_HOME)
    expect(redirectOf(() => guestOnlyLoader(args('/login?next=/dashboard')))).toBe('/dashboard')
    expect(redirectOf(() => guestOnlyLoader(args('/login?next=//evil.com')))).toBe(PORTAL_HOME)
  })
})
