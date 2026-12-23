import type { AppConfig } from '../../config/index.js'
import { conflict, forbidden, unauthorized } from '../../errors/app-error.js'
import { ErrorCodes } from '../../errors/error-codes.js'
import { getLogger } from '../../logging/index.js'
import { ActivityActions, type ActivityLogger } from '../activity-logs/index.js'
import type { AuthRepository, AuthUserRecord } from './auth.repository.js'
import type { LoginBody, RegisterBody } from './auth.schema.js'
import type { RoleName } from './auth.schema.js'
import {
  hashPassword,
  signAccessToken,
  signRefreshToken,
  verifyAgainstDummyHash,
  verifyPassword,
  verifyRefreshToken,
} from './auth.tokens.js'
import type { AuthTokens, AuthUserDto, LoginResult } from './auth.types.js'

export type AuthService = {
  register: (input: RegisterBody) => Promise<LoginResult>
  login: (input: LoginBody) => Promise<LoginResult>
  /** Rotates the refresh token (from the cookie). */
  refreshTokens: (refreshToken: string | null) => Promise<AuthTokens>
  /** Revokes the refresh token (from the cookie), if any. */
  logout: (refreshToken: string | null) => Promise<void>
  /** Housekeeping: drop refresh-token rows that expired before `before`. */
  pruneExpiredRefreshTokens: (before: Date) => Promise<number>
}

function toUserDto(user: AuthUserRecord): AuthUserDto {
  return {
    id: user.id,
    email: user.email,
    role: user.role as RoleName,
    profile: user.profile
      ? {
          firstName: user.profile.firstName,
          lastName: user.profile.lastName,
          displayName: user.profile.displayName,
        }
      : null,
  }
}

const invalidRefresh = () => unauthorized('Invalid or expired refresh token')

export function createAuthService(
  repository: AuthRepository,
  config: AppConfig,
  /** Activity engine (omitted in unit tests). */
  activity?: ActivityLogger,
): AuthService {
  /** Every refresh token is persisted so it can be rotated and revoked. */
  async function issueTokens(user: AuthUserRecord): Promise<AuthTokens> {
    const role = user.role as RoleName
    const refresh = signRefreshToken(config, user.id, role)
    await repository.saveRefreshToken({
      id: refresh.jti,
      userId: user.id,
      expiresAt: refresh.expiresAt,
    })
    return {
      accessToken: signAccessToken(config, user.id, role),
      refreshToken: refresh.token,
      refreshExpiresAt: refresh.expiresAt,
    }
  }

  /** Auth events are about a user who is not signed in yet: pass the user id explicitly. */
  function recordActivity(
    userId: string | null,
    action: (typeof ActivityActions)[keyof typeof ActivityActions],
    failure?: { reason: string },
  ) {
    return activity?.record({
      action,
      userId,
      entity: 'user',
      entityId: userId,
      ...(failure ? { outcome: 'FAILURE' as const, meta: failure } : {}),
    })
  }

  /**
   * Public sign-up (USER) when enabled; otherwise only first-run setup, which creates the
   * clinic's owner account as SUPER while no user exists yet.
   */
  async function createAccount(input: RegisterBody): Promise<AuthUserRecord> {
    const base = {
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
    }

    if (config.allowPublicRegistration) {
      if (await repository.findByEmail(input.email)) {
        throw conflict('Email already registered')
      }
      return repository.createUserWithProfile({
        ...base,
        passwordHash: await hashPassword(input.password),
        role: 'USER',
      })
    }

    const owner = await repository.createFirstUser({
      ...base,
      passwordHash: await hashPassword(input.password),
      role: 'SUPER',
    })
    if (!owner) {
      throw forbidden(
        'Registration is closed. Ask an administrator to create your account.',
        ErrorCodes.REGISTRATION_CLOSED,
      )
    }
    return owner
  }

  return {
    async register(input) {
      const user = await createAccount(input)
      await recordActivity(user.id, ActivityActions.AUTH_REGISTER)
      return { user: toUserDto(user), tokens: await issueTokens(user) }
    },

    async login(input) {
      const user = await repository.findByEmail(input.email)
      const ok = user
        ? await verifyPassword(input.password, user.passwordHash)
        : await verifyAgainstDummyHash(input.password)
      if (!user || !ok || user.status !== 'ACTIVE') {
        const reason = !user ? 'unknown-email' : !ok ? 'wrong-password' : 'inactive-account'
        await recordActivity(user?.id ?? null, ActivityActions.AUTH_LOGIN, { reason })
        throw unauthorized('Invalid email or password')
      }

      await recordActivity(user.id, ActivityActions.AUTH_LOGIN)
      return { user: toUserDto(user), tokens: await issueTokens(user) }
    },

    async refreshTokens(refreshToken) {
      if (!refreshToken) throw invalidRefresh()
      let payload
      try {
        payload = verifyRefreshToken(config, refreshToken)
      } catch {
        throw invalidRefresh()
      }

      const stored = await repository.findRefreshToken(payload.jti)
      if (!stored || stored.userId !== payload.sub) {
        throw invalidRefresh()
      }

      // A revoked token being replayed means it was copied: end every session of that user.
      const rotated = !stored.revokedAt && (await repository.revokeRefreshToken(stored.id))
      if (!rotated) {
        await repository.revokeAllRefreshTokens(stored.userId)
        getLogger().warn({ userId: stored.userId }, 'refresh token reuse detected')
        await recordActivity(stored.userId, ActivityActions.AUTH_TOKEN_REUSE, {
          reason: 'revoked-token-replayed',
        })
        throw invalidRefresh()
      }

      const user = await repository.findById(payload.sub)
      if (!user || user.status !== 'ACTIVE') {
        throw invalidRefresh()
      }

      return issueTokens(user)
    },

    async logout(refreshToken) {
      let payload: ReturnType<typeof verifyRefreshToken> | null
      try {
        payload = refreshToken ? verifyRefreshToken(config, refreshToken) : null
      } catch {
        payload = null // invalid/expired: nothing to revoke; the cookie is cleared anyway
      }

      if (payload) {
        await repository.revokeRefreshToken(payload.jti)
      }
      await recordActivity(payload?.sub ?? null, ActivityActions.AUTH_LOGOUT)
    },

    async pruneExpiredRefreshTokens(before) {
      return repository.deleteExpiredRefreshTokens(before)
    },
  }
}
