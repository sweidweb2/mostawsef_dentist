import { describe, expect, it } from 'vitest'

import { isExternalWebUrl, isSameOrigin } from '../src/navigation.js'

describe('isSameOrigin', () => {
  const origin = 'http://127.0.0.1:47831'

  it('accepts paths on the app origin', () => {
    expect(isSameOrigin('http://127.0.0.1:47831/', origin)).toBe(true)
    expect(isSameOrigin('http://127.0.0.1:47831/super/errors?page=2', origin)).toBe(true)
  })

  it('rejects the userinfo trick that defeats a startsWith check', () => {
    expect(isSameOrigin('http://127.0.0.1:47831@evil.com/', origin)).toBe(false)
  })

  it('rejects other ports, hosts and schemes', () => {
    expect(isSameOrigin('http://127.0.0.1:478310/', origin)).toBe(false)
    expect(isSameOrigin('http://localhost:47831/', origin)).toBe(false)
    expect(isSameOrigin('https://127.0.0.1:47831/', origin)).toBe(false)
    expect(isSameOrigin('file:///C:/Windows/', origin)).toBe(false)
  })

  it('rejects unparsable input', () => {
    expect(isSameOrigin('not a url', origin)).toBe(false)
  })
})

describe('isExternalWebUrl', () => {
  it('allows only http(s)', () => {
    expect(isExternalWebUrl('https://example.com/help')).toBe(true)
    expect(isExternalWebUrl('http://example.com')).toBe(true)
    expect(isExternalWebUrl('file:///C:/Windows/System32/calc.exe')).toBe(false)
    expect(isExternalWebUrl('ms-settings:privacy')).toBe(false)
    expect(isExternalWebUrl('javascript:alert(1)')).toBe(false)
  })
})
