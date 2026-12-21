import { prisma } from '../../database/prisma.js'
import { conflict } from '../../errors/app-error.js'
import type { Role, UserStatus } from '../../generated/prisma/client.js'

export type AuthUserRecord = {
  id: string
  email: string
  passwordHash: string
  role: Role
  status: UserStatus
  profile: {
    firstName: string | null
    lastName: string | null
    displayName: string | null
  } | null
}

export type CreateAuthUserInput = {
  email: string
  passwordHash: string
  role: Role
  firstName?: string
  lastName?: string
}

export type RefreshTokenRecord = {
  id: string
  userId: string
  expiresAt: Date
  revokedAt: Date | null
}

export type AuthRepository = {
  findByEmail: (email: string) => Promise<AuthUserRecord | null>
  findById: (id: string) => Promise<AuthUserRecord | null>
  createUserWithProfile: (input: CreateAuthUserInput) => Promise<AuthUserRecord>
  /** Creates the user only while the users table is empty (first-run setup); null otherwise. */
  createFirstUser: (input: CreateAuthUserInput) => Promise<AuthUserRecord | null>
  saveRefreshToken: (input: { id: string; userId: string; expiresAt: Date }) => Promise<void>
  findRefreshToken: (id: string) => Promise<RefreshTokenRecord | null>
  /** Marks one token revoked; false when it was already revoked (lost a rotation race). */
  revokeRefreshToken: (id: string) => Promise<boolean>
  revokeAllRefreshTokens: (userId: string) => Promise<void>
  deleteExpiredRefreshTokens: (before: Date) => Promise<number>
}

const userInclude = {
  profile: {
    select: { firstName: true, lastName: true, displayName: true },
  },
} as const

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2002'
}

function isSerializationFailure(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2034'
}

function userCreateData(input: CreateAuthUserInput) {
  const displayName = [input.firstName, input.lastName].filter(Boolean).join(' ') || null
  return {
    email: input.email,
    passwordHash: input.passwordHash,
    role: input.role,
    profile: {
      create: {
        firstName: input.firstName ?? null,
        lastName: input.lastName ?? null,
        displayName,
      },
    },
  }
}

export function createAuthRepository(): AuthRepository {
  return {
    async findByEmail(email) {
      return prisma.user.findUnique({ where: { email }, include: userInclude })
    },

    async findById(id) {
      return prisma.user.findUnique({ where: { id }, include: userInclude })
    },

    async createUserWithProfile(input) {
      try {
        return await prisma.user.create({ data: userCreateData(input), include: userInclude })
      } catch (error) {
        // Two concurrent sign-ups with the same email: the unique index decides.
        if (isUniqueViolation(error)) throw conflict('Email already registered')
        throw error
      }
    },

    async createFirstUser(input) {
      try {
        return await prisma.$transaction(
          async (tx) => {
            if ((await tx.user.count()) > 0) return null
            return tx.user.create({ data: userCreateData(input), include: userInclude })
          },
          { isolationLevel: 'Serializable' },
        )
      } catch (error) {
        // A concurrent first-run setup won the race.
        if (isSerializationFailure(error) || isUniqueViolation(error)) return null
        throw error
      }
    },

    async saveRefreshToken(input) {
      await prisma.refreshToken.create({ data: input })
    },

    async findRefreshToken(id) {
      return prisma.refreshToken.findUnique({
        where: { id },
        select: { id: true, userId: true, expiresAt: true, revokedAt: true },
      })
    },

    async revokeRefreshToken(id) {
      const result = await prisma.refreshToken.updateMany({
        where: { id, revokedAt: null },
        data: { revokedAt: new Date() },
      })
      return result.count === 1
    },

    async revokeAllRefreshTokens(userId) {
      await prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      })
    },

    async deleteExpiredRefreshTokens(before) {
      const result = await prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: before } } })
      return result.count
    },
  }
}
