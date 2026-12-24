import { randomInt } from 'node:crypto'

/** No 0/O, 1/I/L: the owner copies the code by hand onto paper. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const GROUPS = 4
const GROUP_LENGTH = 4

/** A new one-time recovery code, e.g. `K7QM-3XRT-9PWA-HC4N` (16 symbols ≈ 79 bits). */
export function generateRecoveryCode(): string {
  const groups: string[] = []
  for (let g = 0; g < GROUPS; g += 1) {
    let group = ''
    for (let i = 0; i < GROUP_LENGTH; i += 1) group += ALPHABET[randomInt(ALPHABET.length)]
    groups.push(group)
  }
  return groups.join('-')
}

/**
 * The form a code is hashed and compared in: upper case, without spaces or dashes, so
 * `k7qm 3xrt-9pwa hc4n` matches `K7QM-3XRT-9PWA-HC4N`.
 */
export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[\s-]/g, '')
}
