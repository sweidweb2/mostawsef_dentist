import { type LoaderFunctionArgs, redirect } from 'react-router-dom'

import { useAuthStore } from '@/stores/authStore'

/** Where a signed-in user lands by default. */
export const PORTAL_HOME = '/dashboard'

/**
 * Accept only same-app paths for `?next=` (blocks open redirects such as `//evil.com`,
 * `/\evil.com` or `https://…`). Anything else falls back to the portal home.
 */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) {
    return PORTAL_HOME
  }
  return raw
}

/**
 * Route middleware for the portal: runs before any protected route renders. Anonymous
 * users are sent to sign-in with `?next=` so they come back to where they were going.
 */
export function requireAuthLoader({ request }: LoaderFunctionArgs) {
  if (!useAuthStore.getState().user) {
    const url = new URL(request.url)
    const next = `${url.pathname}${url.search}`
    throw redirect(next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`)
  }
  return null
}

/**
 * `/` → portal home. Matched loaders run in parallel in React Router, so a child redirect
 * would race the parent guard — check auth here too (anonymous → plain `/login`).
 */
export function portalIndexLoader(args: LoaderFunctionArgs) {
  requireAuthLoader(args)
  return redirect(PORTAL_HOME)
}

/** Route middleware for sign-in: a signed-in user goes straight to the portal. */
export function guestOnlyLoader({ request }: LoaderFunctionArgs) {
  if (useAuthStore.getState().user) {
    throw redirect(safeNextPath(new URL(request.url).searchParams.get('next')))
  }
  return null
}
