import { apiRequest, AUTH_COOKIE_REQUEST, type AuthTokens, refreshTokens } from './api'

export type AuthRole = 'SUPER' | 'USER'

export type AuthUser = {
  id: string
  email: string
  role: AuthRole
  profile: {
    firstName: string | null
    lastName: string | null
    displayName: string | null
  } | null
}

export type { AuthTokens }

/** Login / register answer; the API also sets the httpOnly refresh cookie. */
export type AuthResponse = {
  user: AuthUser
  tokens: AuthTokens
}

export function login(email: string, password: string) {
  return apiRequest<AuthResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
    credentials: 'include',
    skipAuthRefresh: true,
  })
}

export function register(input: {
  email: string
  password: string
  firstName?: string
  lastName?: string
}) {
  return apiRequest<AuthResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
    credentials: 'include',
    skipAuthRefresh: true,
  })
}

export function refresh() {
  return refreshTokens()
}

/** Revokes the refresh cookie's token server-side and clears the cookie. */
export function logout() {
  return apiRequest<void>('/auth/logout', {
    method: 'POST',
    ...AUTH_COOKIE_REQUEST,
    skipAuthRefresh: true,
  })
}
