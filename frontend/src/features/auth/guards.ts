import { type LoaderFunctionArgs, redirect } from 'react-router-dom'

import { useAuthStore } from '@/stores/authStore'

/** Where a signed-in user lands by default. */
export const PORTAL_HOME = '/dashboard'

/** Placeholder origin: `?next=` must resolve against it and stay on it. */
const SAME_APP = 'http://same-app.invalid'

/**
 * Accept only same-app paths for `?next=` (blocks open redirects such as `//evil.com`,
 * `/\evil.com`, `https://…`, or `/<TAB>/evil.com` — browsers strip tabs/newlines from URLs,
 * turning it into `//evil.com`). Returns the parsed path, so what is followed is exactly what
 * was checked. Anything else falls back to the portal home.
 */
export function safeNextPath(raw: string | null | undefined): string {
  // eslint-disable-next-line no-control-regex -- control characters are exactly what we reject
  if (!raw || !raw.startsWith('/') || raw.includes('\\') || /[\s\u0000-\u001f\u007f]/.test(raw)) {
    return PORTAL_HOME
  }
  try {
    const url = new URL(raw, SAME_APP)
    if (url.origin !== SAME_APP) return PORTAL_HOME
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return PORTAL_HOME
  }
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
