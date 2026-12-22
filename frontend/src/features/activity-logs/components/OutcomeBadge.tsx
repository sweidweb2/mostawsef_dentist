import { CircleCheck, CircleX } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import type { ActivityOutcome } from '@/services/activityLogs'

import { OUTCOME_LABELS } from '../activityLabels'

export function OutcomeBadge({ outcome }: { outcome: ActivityOutcome }) {
  const Icon = outcome === 'SUCCESS' ? CircleCheck : CircleX
  return (
    <Badge variant={outcome === 'SUCCESS' ? 'secondary' : 'destructive'}>
      <Icon data-icon="inline-start" aria-hidden />
      {OUTCOME_LABELS[outcome]}
    </Badge>
  )
}
