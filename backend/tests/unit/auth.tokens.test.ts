import jwt from 'jsonwebtoken'
import { describe, expect, it } from 'vitest'

import {
  hashPassword,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyPassword,
  verifyRefreshToken,
} from '../../src/modules/auth/auth.tokens.js'
import { loadTestConfig } from '../helpers/test-config.js'

describe('auth.tokens', () => {
  const config = loadTestConfig()

  it('hashes and verifies passwords', async () => {
    const hash = await hashPassword('password-123')
    expect(hash).not.toBe('password-123')
    expect(await verifyPassword('password-123', hash)).toBe(true)
    expect(await verifyPassword('wrong', hash)).toBe(false)
  })

  it('signs and verifies access tokens', () => {
    const token = signAccessToken(config, 'user-1', 'USER')
    const payload = verifyAccessToken(config, token)
    expect(payload).toMatchObject({
      sub: 'user-1',
      role: 'USER',
      typ: 'access',
    })
  })

  it('signs and verifies refresh tokens', () => {
    const signed = signRefreshToken(config, 'user-1', 'SUPER')
    const payload = verifyRefreshToken(config, signed.token)
    expect(payload).toMatchObject({
      sub: 'user-1',
      role: 'SUPER',
      typ: 'refresh',
      jti: signed.jti,
    })
    expect(signed.expiresAt.getTime()).toBe(payload.exp * 1000)
  })

  it('gives every refresh token a unique jti', () => {
    const a = signRefreshToken(config, 'user-1', 'USER')
    const b = signRefreshToken(config, 'user-1', 'USER')
    expect(a.jti).not.toBe(b.jti)
  })

  it('rejects tokens signed with an algorithm other than HS256', () => {
    const forged = jwt.sign(
      { sub: 'user-1', role: 'SUPER', typ: 'access' },
      config.jwtAccessSecret as string,
      { algorithm: 'HS512' },
    )
    expect(() => verifyAccessToken(config, forged)).toThrow()
  })

  it('rejects unsigned (alg: none) tokens', () => {
    const unsigned = jwt.sign({ sub: 'user-1', role: 'SUPER', typ: 'access' }, '', {
      algorithm: 'none',
    })
    expect(() => verifyAccessToken(config, unsigned)).toThrow()
  })

  it('rejects access token verified as refresh', () => {
    const access = signAccessToken(config, 'user-1', 'USER')
    expect(() => verifyRefreshToken(config, access)).toThrow()
  })
})
