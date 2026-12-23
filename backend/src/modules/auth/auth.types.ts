import type { RoleName } from './auth.schema.js'

/** What the service issues. Only `accessToken` goes in a response body; the refresh token is
 * sent as an httpOnly cookie (auth.cookie.ts) that expires with it. */
export type AuthTokens = {
  accessToken: string
  refreshToken: string
  refreshExpiresAt: Date
}

export type AuthProfileDto = {
  firstName: string | null
  lastName: string | null
  displayName: string | null
}

export type AuthUserDto = {
  id: string
  email: string
  role: RoleName
  profile: AuthProfileDto | null
}

export type LoginResult = {
  user: AuthUserDto
  tokens: AuthTokens
}

/** Body of login / register (the refresh token is in the cookie). */
export type LoginResponse = {
  user: AuthUserDto
  tokens: { accessToken: string }
}
