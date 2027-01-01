import type { BackupFormat, BackupStatus, BackupTrigger } from '@/services/backups'

export const FORMAT_INFO: Record<
  BackupFormat,
  { label: string; extension: string; description: string }
> = {
  JSON: {
    label: 'JSON',
    extension: '.json',
    description:
      'Every table as readable JSON. Best for inspecting data or importing it elsewhere.',
  },
  SQL: {
    label: 'SQL',
    extension: '.sql',
    description: 'A PostgreSQL script that restores every table with psql, in one transaction.',
  },
  DUMP: {
    label: 'Dump (compressed)',
    extension: '.sql.gz',
    description: 'The same SQL script, gzip-compressed — the smallest file, best for archiving.',
  },
}

export const STATUS_LABELS: Record<BackupStatus, string> = {
  RUNNING: 'Running',
  SUCCEEDED: 'Succeeded',
  FAILED: 'Failed',
}

/** Why a backup ran. */
export const TRIGGER_LABELS: Record<BackupTrigger, string> = {
  MANUAL: 'Manual',
  ON_START: 'Automatic · at start',
  DAILY: 'Automatic · daily',
  ON_CLOSE: 'Automatic · on close',
  BEFORE_RESTORE: 'Safety copy · before restore',
  BEFORE_RESET: 'Safety copy · before data reset',
}

export const TRIGGER_OPTIONS = (Object.keys(TRIGGER_LABELS) as BackupTrigger[]).map((value) => ({
  value,
  label: TRIGGER_LABELS[value],
}))

export const FORMAT_OPTIONS = (Object.keys(FORMAT_INFO) as BackupFormat[]).map((value) => ({
  value,
  label: FORMAT_INFO[value].label,
}))

export const STATUS_OPTIONS = (Object.keys(STATUS_LABELS) as BackupStatus[]).map((value) => ({
  value,
  label: STATUS_LABELS[value],
}))

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

/** `48.2 KB` style size. */
export function formatBytes(bytes: number): string {
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024
    unit += 1
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1
  return `${value.toLocaleString(undefined, { maximumFractionDigits: digits })} ${UNITS[unit]}`
}
