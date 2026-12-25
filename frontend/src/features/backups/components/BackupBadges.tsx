import { CircleCheck, CircleX, LoaderCircle } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import type { BackupFormat, BackupStatus } from '@/services/backups'

import { FORMAT_INFO, STATUS_LABELS } from '../backupLabels'

export function StatusBadge({ status }: { status: BackupStatus }) {
  if (status === 'SUCCEEDED') {
    return (
      <Badge variant="secondary" className="bg-action-success-bg text-action-success">
        <CircleCheck data-icon="inline-start" aria-hidden />
        {STATUS_LABELS.SUCCEEDED}
      </Badge>
    )
  }
  if (status === 'FAILED') {
    return (
      <Badge variant="destructive">
        <CircleX data-icon="inline-start" aria-hidden />
        {STATUS_LABELS.FAILED}
      </Badge>
    )
  }
  return (
    <Badge variant="outline">
      <LoaderCircle data-icon="inline-start" className="animate-spin" aria-hidden />
      {STATUS_LABELS.RUNNING}
    </Badge>
  )
}

export function FormatBadge({ format }: { format: BackupFormat }) {
  return (
    <Badge variant="outline" className="font-mono">
      {FORMAT_INFO[format].extension}
    </Badge>
  )
}
