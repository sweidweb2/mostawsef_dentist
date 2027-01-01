import { describe, expect, it } from 'vitest'

import { nameInitials } from '@/features/clinic/components/nameInitials'

describe('nameInitials', () => {
  it('takes the first letter of the first two words', () => {
    expect(nameInitials('Lina Haddad')).toBe('LH')
    expect(nameInitials('  lina   maria haddad ')).toBe('LM')
    expect(nameInitials('أحمد سالم')).toBe('أس')
  })

  it('one letter for a one-word name; "?" when blank', () => {
    expect(nameInitials('Sara')).toBe('S')
    expect(nameInitials('   ')).toBe('?')
  })
})
