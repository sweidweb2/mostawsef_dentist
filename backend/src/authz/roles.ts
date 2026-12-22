import type { RoleName } from '../modules/auth/auth.schema.js'

/** Roles with admin privileges. SUPER (the clinic owner) is the only elevated role. */
export const ADMIN_ROLES: readonly RoleName[] = ['SUPER'] as const

export function hasAnyRole(
  roles: readonly string[] | undefined,
  allowed: readonly RoleName[],
): boolean {
  if (!roles?.length || allowed.length === 0) return false
  return allowed.some((role) => roles.includes(role))
}

export function isAdmin(roles: readonly string[] | undefined): boolean {
  return hasAnyRole(roles, ADMIN_ROLES)
}

export function isSuper(roles: readonly string[] | undefined): boolean {
  return hasAnyRole(roles, ['SUPER'])
}
