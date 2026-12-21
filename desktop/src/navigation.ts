/**
 * True only when `url` is on exactly `origin` (scheme + host + port).
 * A prefix check is not enough: `http://127.0.0.1:47831@evil.com/` starts with the origin
 * string but navigates to evil.com (the prefix is parsed as userinfo).
 */
export function isSameOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === new URL(origin).origin
  } catch {
    return false
  }
}

/** Only plain web links may be handed to the OS browser. */
export function isExternalWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}
