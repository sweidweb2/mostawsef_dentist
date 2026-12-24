import type { AuthUser } from '../../../../shared/src/auth.js'

/** The API contract (`shared/src/auth.ts`), under the names this module uses. */
export type {
  AuthProfile as AuthProfileDto,
  AuthUser as AuthUserDto,
  LoginResponse,
  RecoveryResponse,
  SetupStatus,
} from '../../../../shared/src/auth.js'

/** What the service issues. Only `accessToken` goes in a response body; the refresh token is
 * sent as an httpOnly cookie (auth.cookie.ts) that expires with it. */
export type AuthTokens = {
  accessToken: string
  refreshToken: string
  refreshExpiresAt: Date
}

export type LoginResult = {
  user: AuthUser
  tokens: AuthTokens
}

/** Setup / recovery: a session plus the new one-time recovery code (shown once). */
export type RecoveryResult = LoginResult & { recoveryCode: string }
