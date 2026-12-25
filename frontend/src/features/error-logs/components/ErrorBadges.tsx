import { cn } from 'cn'
import { CircleAlert, CircleCheck, CircleDot, OctagonAlert, TriangleAlert } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import type { ErrorSeverity } from '@/services/errorLogs'

import { SEVERITY_LABELS } from '../errorLabels'

const SEVERITY_STYLE: Record<ErrorSeverity, { icon: typeof CircleAlert; className: string }> = {
  WARNING: { icon: TriangleAlert, className: 'bg-action-warning-bg text-action-warning' },
  ERROR: { icon: CircleAlert, className: 'bg-destructive/10 text-destructive' },
  CRITICAL: { icon: OctagonAlert, className: 'bg-destructive text-white' },
}

export function SeverityBadge({ severity }: { severity: ErrorSeverity }) {
  const { icon: Icon, className } = SEVERITY_STYLE[severity]
  return (
    <Badge variant="secondary" className={cn(className)}>
      <Icon data-icon="inline-start" aria-hidden />
      {SEVERITY_LABELS[severity]}
    </Badge>
  )
}

export function StateBadge({ resolved }: { resolved: boolean }) {
  return resolved ? (
    <Badge variant="secondary">
      <CircleCheck data-icon="inline-start" aria-hidden />
      Resolved
    </Badge>
  ) : (
    <Badge variant="outline">
      <CircleDot data-icon="inline-start" aria-hidden />
      Open
    </Badge>
  )
}
