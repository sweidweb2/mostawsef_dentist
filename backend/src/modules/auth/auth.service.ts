import { OWNER_EMAIL } from '../../../../shared/src/auth.js'
import type { AppConfig } from '../../config/index.js'
import { conflict, forbidden, unauthorized } from '../../errors/app-error.js'
import { ErrorCodes } from '../../errors/error-codes.js'
import { getLogger } from '../../logging/index.js'
import { ActivityActions, type ActivityLogger } from '../activity-logs/index.js'
import { generateRecoveryCode, normalizeRecoveryCode } from './auth.recovery.js'
import type { AuthRepository, AuthUserRecord } from './auth.repository.js'
import type {
  ChangePasswordBody,
  LoginBody,
  RecoverBody,
  RegisterBody,
  SetupBody,
} from './auth.schema.js'
import type { RoleName } from './auth.schema.js'
import {
  hashPassword,
  signAccessToken,
  signRefreshToken,
  verifyAgainstDummyHash,
  verifyPassword,
  verifyRefreshToken,
} from './auth.tokens.js'
import type {
  AuthTokens,
  AuthUserDto,
  LoginResult,
  RecoveryResult,
  SetupStatus,
} from './auth.types.js'

export type AuthService = {
  register: (input: RegisterBody) => Promise<LoginResult>
  login: (input: LoginBody) => Promise<LoginResult>
  /** Whether the owner account still has to be created (no user exists yet). */
  getSetupStatus: () => Promise<SetupStatus>
  /** First run: creates the owner (SUPER, `OWNER_EMAIL`) with the password they chose. */
  setupOwner: (input: SetupBody) => Promise<RecoveryResult>
  /** Signed-in user changes their password; every other session of theirs ends. */
  changePassword: (userId: string, input: ChangePasswordBody) => Promise<LoginResult>
  /** Forgotten password: the one-time recovery code sets a new password and issues a new code. */
  recoverPassword: (input: RecoverBody) => Promise<RecoveryResult>
  /** Rotates the refresh token (from the cookie). */
  refreshTokens: (refreshToken: string | null) => Promise<AuthTokens>
  /** Revokes the refresh token (from the cookie), if any. */
  logout: (refreshToken: string | null) => Promise<void>
  /** Whether `password` is this active account's (re-confirming a sensitive action). */
  checkPassword: (userId: string, password: string) => Promise<boolean>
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
const invalidRecovery = () =>
  unauthorized('Invalid email or recovery code', ErrorCodes.INVALID_RECOVERY_CODE)

/** A new recovery code and the hash that is stored for it. */
async function newRecoveryCode(): Promise<{ code: string; hash: string }> {
  const code = generateRecoveryCode()
  return { code, hash: await hashPassword(normalizeRecoveryCode(code)) }
}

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

    async getSetupStatus() {
      return { needsSetup: (await repository.countUsers()) === 0, email: OWNER_EMAIL }
    },

    async setupOwner(input) {
      const [passwordHash, recovery] = await Promise.all([
        hashPassword(input.password),
        newRecoveryCode(),
      ])
      const owner = await repository.createFirstUser({
        email: OWNER_EMAIL,
        passwordHash,
        recoveryCodeHash: recovery.hash,
        role: 'SUPER',
      })
      if (!owner) {
        throw conflict(
          'The admin account is already set up. Sign in instead.',
          ErrorCodes.SETUP_ALREADY_DONE,
        )
      }
      await recordActivity(owner.id, ActivityActions.AUTH_SETUP)
      return {
        user: toUserDto(owner),
        tokens: await issueTokens(owner),
        recoveryCode: recovery.code,
      }
    },

    async changePassword(userId, input) {
      const user = await repository.findById(userId)
      if (!user || user.status !== 'ACTIVE') throw unauthorized()
      if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
        await recordActivity(user.id, ActivityActions.AUTH_PASSWORD_CHANGE, {
          reason: 'wrong-password',
        })
        throw forbidden('The current password is not correct', ErrorCodes.WRONG_PASSWORD)
      }

      await repository.updateCredentials(user.id, {
        passwordHash: await hashPassword(input.newPassword),
      })
      // Sessions opened with the old password end; this one continues with new tokens.
      await repository.revokeAllRefreshTokens(user.id)
      await recordActivity(user.id, ActivityActions.AUTH_PASSWORD_CHANGE)
      return { user: toUserDto(user), tokens: await issueTokens(user) }
    },

    async checkPassword(userId, password) {
      const user = await repository.findById(userId)
      if (!user || user.status !== 'ACTIVE') return verifyAgainstDummyHash(password)
      return verifyPassword(password, user.passwordHash)
    },

    async recoverPassword(input) {
      const user = await repository.findByEmail(input.email)
      const code = normalizeRecoveryCode(input.recoveryCode)
      const storedHash = user?.recoveryCodeHash ?? null
      const ok = storedHash
        ? await verifyPassword(code, storedHash)
        : await verifyAgainstDummyHash(code)
      if (!user || !storedHash || !ok || user.status !== 'ACTIVE') {
        const reason = !user
          ? 'unknown-email'
          : !storedHash
            ? 'no-recovery-code'
            : !ok
              ? 'wrong-code'
              : 'inactive-account'
        await recordActivity(user?.id ?? null, ActivityActions.AUTH_PASSWORD_RECOVER, { reason })
        throw invalidRecovery()
      }

      const [passwordHash, recovery] = await Promise.all([
        hashPassword(input.newPassword),
        newRecoveryCode(),
      ])
      // The code works once: a second, concurrent use of it finds it already replaced.
      const updated = await repository.updateCredentials(
        user.id,
        { passwordHash, recoveryCodeHash: recovery.hash },
        storedHash,
      )
      if (!updated) throw invalidRecovery()

      await repository.revokeAllRefreshTokens(user.id)
      await recordActivity(user.id, ActivityActions.AUTH_PASSWORD_RECOVER)
      return {
        user: toUserDto(user),
        tokens: await issueTokens(user),
        recoveryCode: recovery.code,
      }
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
