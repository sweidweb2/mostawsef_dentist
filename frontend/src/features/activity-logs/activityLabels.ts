import type { ActivityLog, ActivityOutcome } from '@/services/activityLogs'

export const OUTCOME_LABELS: Record<ActivityOutcome, string> = {
  SUCCESS: 'Success',
  FAILURE: 'Failed',
}

/** Who did it: the user's email, or what kind of actor it was. */
export function actorLabel(log: Pick<ActivityLog, 'user' | 'action'>): string {
  if (log.user) return log.user.email
  return log.action.startsWith('system.') ? 'System' : 'Anonymous'
}

/** `appointment` + `cmx…9f2a` → `appointment #9f2a…` style short reference. */
export function entityLabel(log: Pick<ActivityLog, 'entity' | 'entityId'>): string | null {
  if (!log.entity) return null
  return log.entityId ? `${log.entity} #${log.entityId.slice(-6)}` : log.entity
}
