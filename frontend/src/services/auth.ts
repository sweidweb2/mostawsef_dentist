import type { AuthUser, LoginResponse, RecoveryResponse, Role, SetupStatus } from '@shared/auth'

import { apiRequest, AUTH_COOKIE_REQUEST, type AuthTokens, refreshTokens } from './api'

export type { AuthUser }
export type AuthRole = Role
export type { AuthTokens }

/** Login / register answer; the API also sets the httpOnly refresh cookie. */
export type AuthResponse = LoginResponse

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

/** Whether the owner still has to choose the admin password (first launch). */
export function getSetupStatus() {
  return apiRequest<SetupStatus>('/auth/setup', { skipAuthRefresh: true })
}

/** First launch: creates the admin account with the chosen password; signs in. */
export function setupOwner(password: string) {
  return apiRequest<RecoveryResponse>('/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ password }),
    credentials: 'include',
    skipAuthRefresh: true,
  })
}

/** Forgotten password: the recovery code sets a new one; answers with a new recovery code. */
export function recoverPassword(input: {
  email: string
  recoveryCode: string
  newPassword: string
}) {
  return apiRequest<RecoveryResponse>('/auth/recover', {
    method: 'POST',
    body: JSON.stringify(input),
    credentials: 'include',
    skipAuthRefresh: true,
  })
}

/** Signed in: replace the password. Other sessions end; this one gets new tokens. */
export function changePassword(input: { currentPassword: string; newPassword: string }) {
  return apiRequest<AuthResponse>('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(input),
    credentials: 'include',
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
