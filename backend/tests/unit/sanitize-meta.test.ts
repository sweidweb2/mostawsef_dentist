import { describe, expect, it } from 'vitest'

import { sanitizeMeta } from '../../src/logging/sanitize-meta.js'

describe('sanitizeMeta', () => {
  it('returns undefined for empty input', () => {
    expect(sanitizeMeta(undefined)).toBeUndefined()
    expect(sanitizeMeta({})).toBeUndefined()
    expect(sanitizeMeta({ skipped: undefined })).toBeUndefined()
  })

  it('drops secret-looking keys at any depth', () => {
    expect(
      sanitizeMeta({
        password: 'x',
        refreshToken: 'y',
        nested: { apiKey: 'z', Authorization: 'Bearer t', keep: 1 },
      }),
    ).toEqual({ nested: { keep: 1 } })
  })

  it('caps strings, arrays and depth', () => {
    const meta = sanitizeMeta({
      long: 'a'.repeat(400),
      list: Array.from({ length: 50 }, (_, i) => i),
      deep: { a: { b: { c: 1 } } },
    })!
    expect((meta.long as string).length).toBe(301)
    expect(meta.list).toHaveLength(20)
    expect(meta.deep).toEqual({ a: { b: '[depth limit]' } })
  })

  it('serializes dates and replaces oversized payloads', () => {
    expect(sanitizeMeta({ at: new Date('2026-01-01T00:00:00.000Z') })).toEqual({
      at: '2026-01-01T00:00:00.000Z',
    })
    const big = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, 'x'.repeat(250)]))
    expect(sanitizeMeta(big)).toMatchObject({ truncated: true })
  })
})
