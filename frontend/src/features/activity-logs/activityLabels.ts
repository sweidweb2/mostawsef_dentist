import type { ActivityLogListItem, ActivityOutcome } from '@/services/activityLogs'

export const OUTCOME_LABELS: Record<ActivityOutcome, string> = {
  SUCCESS: 'Success',
  FAILURE: 'Failed',
}

/**
 * Who did it: the user's email, or what kind of actor it was. The clinic screens work without
 * signing in, so their changes have no user: they are the clinic's, not anonymous.
 */
export function actorLabel(log: Pick<ActivityLogListItem, 'user' | 'action'>): string {
  if (log.user) return log.user.email
  if (log.action.startsWith('system.')) return 'System'
  if (log.action.startsWith('auth.')) return 'Anonymous'
  return 'Clinic'
}

/** `appointment` + `cmx…9f2a` → `appointment #9f2a…` style short reference. */
export function entityLabel(log: Pick<ActivityLogListItem, 'entity' | 'entityId'>): string | null {
  if (!log.entity) return null
  return log.entityId ? `${log.entity} #${log.entityId.slice(-6)}` : log.entity
}
