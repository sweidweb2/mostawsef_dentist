import type { AuthUser } from '@/services/auth'

/** Two-letter initials from the profile name, falling back to the email. */
export function userInitials(user: AuthUser | null): string {
  if (!user) return '?'
  const { firstName, lastName, displayName } = user.profile ?? {}
  const fromNames = `${firstName?.[0] ?? ''}${lastName?.[0] ?? ''}`
  if (fromNames) return fromNames.toUpperCase()
  const words = (displayName ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length > 0)
    return words
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase()
  return user.email.slice(0, 1).toUpperCase()
}
