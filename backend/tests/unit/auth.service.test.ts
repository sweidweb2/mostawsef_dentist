import { beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  AuthRepository,
  AuthUserRecord,
  RefreshTokenRecord,
} from '../../src/modules/auth/auth.repository.js'
import { createAuthService } from '../../src/modules/auth/auth.service.js'
import { verifyAgainstDummyHash, verifyPassword } from '../../src/modules/auth/auth.tokens.js'
import { loadTestConfig } from '../helpers/test-config.js'

vi.mock('../../src/modules/auth/auth.tokens.js', () => ({
  hashPassword: vi.fn(async (password: string) => `hash:${password}`),
  verifyPassword: vi.fn(
    async (password: string, passwordHash: string) => passwordHash === `hash:${password}`,
  ),
  verifyAgainstDummyHash: vi.fn(async () => false),
  signAccessToken: vi.fn(() => 'access-token'),
  signRefreshToken: vi.fn(() => ({
    token: 'refresh-token',
    jti: 'jti-new',
    expiresAt: new Date('2030-01-01T00:00:00Z'),
  })),
  verifyRefreshToken: vi.fn((_config: unknown, token: string) => {
    if (token === 'bad') throw new Error('invalid')
    return { sub: 'user-1', role: 'USER', typ: 'refresh' as const, jti: 'jti-old', exp: 0 }
  }),
}))

function makeUser(overrides: Partial<AuthUserRecord> = {}): AuthUserRecord {
  return {
    id: 'user-1',
    email: 'user@example.com',
    passwordHash: 'hash:secret123',
    role: 'USER',
    status: 'ACTIVE',
    profile: {
      firstName: 'Ada',
      lastName: 'Lovelace',
      displayName: 'Ada Lovelace',
    },
    ...overrides,
  }
}

function storedToken(overrides: Partial<RefreshTokenRecord> = {}): RefreshTokenRecord {
  return {
    id: 'jti-old',
    userId: 'user-1',
    expiresAt: new Date('2030-01-01T00:00:00Z'),
    revokedAt: null,
    ...overrides,
  }
}

describe('auth.service', () => {
  const openConfig = loadTestConfig({ ALLOW_PUBLIC_REGISTRATION: 'true' })
  const closedConfig = loadTestConfig({ ALLOW_PUBLIC_REGISTRATION: 'false' })
  let repository: AuthRepository

  beforeEach(() => {
    vi.clearAllMocks()
    repository = {
      findByEmail: vi.fn(),
      findById: vi.fn(),
      createUserWithProfile: vi.fn(),
      createFirstUser: vi.fn(),
      saveRefreshToken: vi.fn(),
      findRefreshToken: vi.fn(),
      revokeRefreshToken: vi.fn(async () => true),
      revokeAllRefreshTokens: vi.fn(),
      deleteExpiredRefreshTokens: vi.fn(),
    }
  })

  describe('register', () => {
    it('with public sign-up: creates a USER, persists the refresh token, returns tokens', async () => {
      vi.mocked(repository.findByEmail).mockResolvedValue(null)
      vi.mocked(repository.createUserWithProfile).mockResolvedValue(makeUser())

      const service = createAuthService(repository, openConfig)
      const result = await service.register({
        email: 'user@example.com',
        password: 'secret123',
        firstName: 'Ada',
        lastName: 'Lovelace',
      })

      expect(result.user.role).toBe('USER')
      expect(result.tokens).toEqual({
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        refreshExpiresAt: new Date('2030-01-01T00:00:00Z'),
      })
      expect(repository.createUserWithProfile).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'user@example.com', role: 'USER' }),
      )
      expect(repository.saveRefreshToken).toHaveBeenCalledWith({
        id: 'jti-new',
        userId: 'user-1',
        expiresAt: new Date('2030-01-01T00:00:00Z'),
      })
    })

    it('with public sign-up: rejects a duplicate email', async () => {
      vi.mocked(repository.findByEmail).mockResolvedValue(makeUser())
      const service = createAuthService(repository, openConfig)

      await expect(
        service.register({ email: 'user@example.com', password: 'secret123' }),
      ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' })
    })

    it('when closed: the first account becomes SUPER (first-run setup)', async () => {
      vi.mocked(repository.createFirstUser).mockResolvedValue(makeUser({ role: 'SUPER' }))
      const service = createAuthService(repository, closedConfig)

      const result = await service.register({ email: 'owner@example.com', password: 'secret123' })

      expect(result.user.role).toBe('SUPER')
      expect(repository.createFirstUser).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'SUPER' }),
      )
      expect(repository.createUserWithProfile).not.toHaveBeenCalled()
    })

    it('when closed: refuses once any user exists', async () => {
      vi.mocked(repository.createFirstUser).mockResolvedValue(null)
      const service = createAuthService(repository, closedConfig)

      await expect(
        service.register({ email: 'late@example.com', password: 'secret123' }),
      ).rejects.toMatchObject({ status: 403, code: 'REGISTRATION_CLOSED' })
    })
  })

  describe('login', () => {
    it('logs in with valid credentials', async () => {
      vi.mocked(repository.findByEmail).mockResolvedValue(makeUser())
      const service = createAuthService(repository, openConfig)

      const result = await service.login({ email: 'user@example.com', password: 'secret123' })

      expect(result.user.id).toBe('user-1')
      expect(result.tokens.accessToken).toBe('access-token')
    })

    it('rejects a wrong password', async () => {
      vi.mocked(repository.findByEmail).mockResolvedValue(makeUser())
      const service = createAuthService(repository, openConfig)

      await expect(
        service.login({ email: 'user@example.com', password: 'wrong' }),
      ).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' })
    })

    it('still spends a bcrypt check on unknown emails (no timing oracle)', async () => {
      vi.mocked(repository.findByEmail).mockResolvedValue(null)
      const service = createAuthService(repository, openConfig)

      await expect(
        service.login({ email: 'nobody@example.com', password: 'secret123' }),
      ).rejects.toMatchObject({ status: 401 })
      expect(verifyAgainstDummyHash).toHaveBeenCalledWith('secret123')
    })

    it('rejects inactive users after the same password check', async () => {
      vi.mocked(repository.findByEmail).mockResolvedValue(makeUser({ status: 'INACTIVE' }))
      const service = createAuthService(repository, openConfig)

      await expect(
        service.login({ email: 'user@example.com', password: 'secret123' }),
      ).rejects.toMatchObject({ status: 401 })
      expect(verifyPassword).toHaveBeenCalled()
    })
  })

  describe('refreshTokens', () => {
    it('rotates: revokes the presented token and issues a new persisted one', async () => {
      vi.mocked(repository.findRefreshToken).mockResolvedValue(storedToken())
      vi.mocked(repository.findById).mockResolvedValue(makeUser())
      const service = createAuthService(repository, openConfig)

      const tokens = await service.refreshTokens('good')

      expect(tokens).toEqual({
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        refreshExpiresAt: new Date('2030-01-01T00:00:00Z'),
      })
      expect(repository.revokeRefreshToken).toHaveBeenCalledWith('jti-old')
      expect(repository.saveRefreshToken).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'jti-new' }),
      )
    })

    it('rejects a token signature that does not verify', async () => {
      const service = createAuthService(repository, openConfig)
      await expect(service.refreshTokens('bad')).rejects.toMatchObject({
        status: 401,
      })
    })

    it('rejects a token with no stored row', async () => {
      vi.mocked(repository.findRefreshToken).mockResolvedValue(null)
      const service = createAuthService(repository, openConfig)
      await expect(service.refreshTokens('good')).rejects.toMatchObject({
        status: 401,
      })
    })

    it('treats reuse of a revoked token as theft and revokes every session', async () => {
      vi.mocked(repository.findRefreshToken).mockResolvedValue(
        storedToken({ revokedAt: new Date() }),
      )
      const service = createAuthService(repository, openConfig)

      await expect(service.refreshTokens('good')).rejects.toMatchObject({
        status: 401,
      })
      expect(repository.revokeAllRefreshTokens).toHaveBeenCalledWith('user-1')
      expect(repository.saveRefreshToken).not.toHaveBeenCalled()
    })

    it('rejects refresh for an inactive user', async () => {
      vi.mocked(repository.findRefreshToken).mockResolvedValue(storedToken())
      vi.mocked(repository.findById).mockResolvedValue(makeUser({ status: 'INACTIVE' }))
      const service = createAuthService(repository, openConfig)

      await expect(service.refreshTokens('good')).rejects.toMatchObject({
        status: 401,
      })
    })
  })

  describe('logout', () => {
    it('revokes the presented refresh token', async () => {
      const service = createAuthService(repository, openConfig)
      await expect(service.logout('good')).resolves.toBeUndefined()
      expect(repository.revokeRefreshToken).toHaveBeenCalledWith('jti-old')
    })

    it('resolves for an invalid token without touching the database', async () => {
      const service = createAuthService(repository, openConfig)
      await expect(service.logout('bad')).resolves.toBeUndefined()
      expect(repository.revokeRefreshToken).not.toHaveBeenCalled()
    })
  })
})
