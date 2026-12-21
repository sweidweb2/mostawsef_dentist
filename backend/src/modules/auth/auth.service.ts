import type { AppConfig } from '../../config/index.js'
import { conflict, forbidden, unauthorized } from '../../errors/app-error.js'
import { ErrorCodes } from '../../errors/error-codes.js'
import { getLogger } from '../../logging/index.js'
import type { LoggingService } from '../logging/index.js'
import type { AuthRepository, AuthUserRecord } from './auth.repository.js'
import type { LoginBody, RefreshBody, RegisterBody } from './auth.schema.js'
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
  refreshTokens: (input: RefreshBody) => Promise<AuthTokens>
  logout: (input: RefreshBody) => Promise<void>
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
  logging?: LoggingService,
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
    }
  }

  async function recordActivity(userId: string | null, action: string) {
    try {
      await logging?.recordActivity({ userId, action, entity: 'user', entityId: userId })
    } catch (error) {
      getLogger().error({ err: error }, `failed to write ${action} activity`)
    }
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
      await recordActivity(user.id, 'auth.register')
      return { user: toUserDto(user), tokens: await issueTokens(user) }
    },

    async login(input) {
      const user = await repository.findByEmail(input.email)
      const ok = user
        ? await verifyPassword(input.password, user.passwordHash)
        : await verifyAgainstDummyHash(input.password)
      if (!user || !ok || user.status !== 'ACTIVE') {
        throw unauthorized('Invalid email or password')
      }

      await recordActivity(user.id, 'auth.login')
      return { user: toUserDto(user), tokens: await issueTokens(user) }
    },

    async refreshTokens(input) {
      let payload
      try {
        payload = verifyRefreshToken(config, input.refreshToken)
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
        throw invalidRefresh()
      }

      const user = await repository.findById(payload.sub)
      if (!user || user.status !== 'ACTIVE') {
        throw invalidRefresh()
      }

      return issueTokens(user)
    },

    async logout(input) {
      let payload
      try {
        payload = verifyRefreshToken(config, input.refreshToken)
      } catch {
        payload = null // invalid/expired: nothing to revoke; the client discards its tokens anyway
      }

      if (payload) {
        await repository.revokeRefreshToken(payload.jti)
      }
      await recordActivity(payload?.sub ?? null, 'auth.logout')
    },

    async pruneExpiredRefreshTokens(before) {
      return repository.deleteExpiredRefreshTokens(before)
    },
  }
}
