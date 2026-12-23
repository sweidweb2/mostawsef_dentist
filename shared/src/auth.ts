/**
 * Header the web client sends on cookie-authenticated auth calls (`/auth/refresh`, `/auth/logout`).
 * A cross-site page can't set a custom header without a CORS preflight, which the API refuses
 * for untrusted origins — so a request carrying it comes from the app itself (CSRF guard).
 */
export const AUTH_CSRF_HEADER = 'X-Requested-With'
export const AUTH_CSRF_VALUE = 'fetch'

/** Account roles. SUPER is the clinic owner (the only elevated role). */
export const ROLES = ['SUPER', 'USER'] as const
export type Role = (typeof ROLES)[number]

export type AuthProfile = {
  firstName: string | null
  lastName: string | null
  displayName: string | null
}

/** The signed-in user as login / register return it. */
export type AuthUser = {
  id: string
  email: string
  role: Role
  profile: AuthProfile | null
}

/** Body of login / register. The refresh token is never in it: it is an httpOnly cookie. */
export type LoginResponse = {
  user: AuthUser
  tokens: { accessToken: string }
}
