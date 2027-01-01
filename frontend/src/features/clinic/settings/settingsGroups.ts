import {
  DatabaseBackup,
  type LucideIcon,
  SlidersHorizontal,
  Stethoscope,
  Wallet,
} from 'lucide-react'

/** The Settings groups, in nav order. The id is the `?section=` value in the URL. */
export const SETTINGS_GROUPS = [
  { id: 'general', icon: SlidersHorizontal },
  { id: 'clinic', icon: Stethoscope },
  { id: 'accounting', icon: Wallet },
  { id: 'backups', icon: DatabaseBackup },
] as const satisfies readonly { id: string; icon: LucideIcon }[]

export type SettingsGroupId = (typeof SETTINGS_GROUPS)[number]['id']

/** `?section=` value → group; unknown or missing falls back to the first one. */
export function settingsGroupOf(value: string | null): SettingsGroupId {
  return SETTINGS_GROUPS.find((group) => group.id === value)?.id ?? SETTINGS_GROUPS[0].id
}
