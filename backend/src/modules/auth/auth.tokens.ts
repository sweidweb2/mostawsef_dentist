import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import type { SignOptions, VerifyOptions } from 'jsonwebtoken'
import jwt from 'jsonwebtoken'

import type { AppConfig } from '../../config/index.js'
import { requireJwtSecrets } from '../../config/index.js'
import type { RoleName } from './auth.schema.js'

const BCRYPT_ROUNDS = 12
const JWT_ALGORITHM = 'HS256' as const
const VERIFY_OPTIONS: VerifyOptions = { algorithms: [JWT_ALGORITHM] }

export type AccessTokenPayload = {
  sub: string
  role: RoleName
  typ: 'access'
}

export type RefreshTokenPayload = {
  sub: string
  role: RoleName
  typ: 'refresh'
  /** Refresh-token row id (`refresh_tokens.id`). */
  jti: string
  exp: number
}

export type SignedRefreshToken = {
  token: string
  jti: string
  expiresAt: Date
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS)
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash)
}

let dummyHash: Promise<string> | null = null

/**
 * Burn the same bcrypt time as a real check when the email is unknown, so response time does
 * not reveal which emails have accounts. Always resolves false.
 */
export async function verifyAgainstDummyHash(password: string): Promise<false> {
  dummyHash ??= bcrypt.hash('dummy-password-for-timing', BCRYPT_ROUNDS)
  await bcrypt.compare(password, await dummyHash)
  return false
}

export function signAccessToken(config: AppConfig, userId: string, role: RoleName): string {
  const { accessSecret } = requireJwtSecrets(config)
  const options: SignOptions = {
    algorithm: JWT_ALGORITHM,
    expiresIn: config.jwtAccessExpiresIn as SignOptions['expiresIn'],
  }
  const payload: AccessTokenPayload = { sub: userId, role, typ: 'access' }
  return jwt.sign(payload, accessSecret, options)
}

export function signRefreshToken(
  config: AppConfig,
  userId: string,
  role: RoleName,
): SignedRefreshToken {
  const { refreshSecret } = requireJwtSecrets(config)
  const jti = randomUUID()
  const token = jwt.sign({ sub: userId, role, typ: 'refresh' }, refreshSecret, {
    algorithm: JWT_ALGORITHM,
    expiresIn: config.jwtRefreshExpiresIn as SignOptions['expiresIn'],
    jwtid: jti,
  })
  const { exp } = jwt.decode(token) as { exp: number }
  return { token, jti, expiresAt: new Date(exp * 1000) }
}

export function verifyAccessToken(config: AppConfig, token: string): AccessTokenPayload {
  const { accessSecret } = requireJwtSecrets(config)
  const decoded = jwt.verify(token, accessSecret, VERIFY_OPTIONS)
  if (typeof decoded !== 'object' || decoded === null) {
    throw new Error('Invalid access token')
  }
  const payload = decoded as AccessTokenPayload
  if (payload.typ !== 'access' || !payload.sub || !payload.role) {
    throw new Error('Invalid access token payload')
  }
  return payload
}

export function verifyRefreshToken(config: AppConfig, token: string): RefreshTokenPayload {
  const { refreshSecret } = requireJwtSecrets(config)
  const decoded = jwt.verify(token, refreshSecret, VERIFY_OPTIONS)
  if (typeof decoded !== 'object' || decoded === null) {
    throw new Error('Invalid refresh token')
  }
  const payload = decoded as RefreshTokenPayload
  if (payload.typ !== 'refresh' || !payload.sub || !payload.role || !payload.jti) {
    throw new Error('Invalid refresh token payload')
  }
  return payload
}
