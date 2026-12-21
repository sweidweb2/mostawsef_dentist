import { describe, expect, it } from 'vitest'

import { userInitials } from '@/features/portal/userInitials'
import type { AuthUser } from '@/services/auth'

function user(profile: AuthUser['profile'], email = 'sara@clinic.test'): AuthUser {
  return { id: 'u1', email, role: 'SUPER', profile }
}

describe('userInitials', () => {
  it('uses first + last name', () => {
    expect(userInitials(user({ firstName: 'sara', lastName: 'haddad', displayName: null }))).toBe(
      'SH',
    )
  })

  it('falls back to the display name, then the email', () => {
    expect(
      userInitials(user({ firstName: null, lastName: null, displayName: 'Dr Omar Ali' })),
    ).toBe('DO')
    expect(userInitials(user(null))).toBe('S')
  })

  it('shows a placeholder without a user', () => {
    expect(userInitials(null)).toBe('?')
  })
})
