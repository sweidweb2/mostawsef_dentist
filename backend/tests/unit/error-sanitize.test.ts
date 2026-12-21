import { describe, expect, it } from 'vitest'

import { describeError } from '../../src/errors/error-sanitize.js'

class PrismaClientKnownRequestError extends Error {
  code = 'P2002'
  constructor(message: string) {
    super(message)
    this.name = 'PrismaClientKnownRequestError'
  }
}

describe('describeError', () => {
  it('drops Prisma messages (they can quote row values) but keeps class, code and frames', () => {
    const error = new PrismaClientKnownRequestError(
      'Unique constraint failed on the fields: (`phone`) value "+961 70 123 456"',
    )
    const safe = describeError(error)

    expect(safe.message).toBe('PrismaClientKnownRequestError P2002')
    expect(safe.stack).not.toContain('+961')
    expect(safe.stack).toContain('at ')
  })

  it('caps long ordinary messages', () => {
    const safe = describeError(new Error('x'.repeat(2000)))
    expect(safe.message.length).toBeLessThanOrEqual(501)
  })

  it('handles non-Error throws', () => {
    expect(describeError('boom')).toEqual({
      name: 'NonError',
      message: 'Non-error value thrown',
      stack: null,
    })
  })
})
