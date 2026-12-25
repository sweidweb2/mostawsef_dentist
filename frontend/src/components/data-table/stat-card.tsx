import { cn } from 'cn'
import type { LucideIcon } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

type StatTone = 'default' | 'success' | 'warning' | 'danger'

const toneClassName: Record<StatTone, string> = {
  default: 'bg-primary/10 text-primary',
  success: 'bg-action-success-bg text-action-success',
  warning: 'bg-action-warning-bg text-action-warning',
  danger: 'bg-destructive/10 text-destructive',
}

type StatCardProps = {
  label: string
  /** A count, or text already formatted (e.g. money). */
  value: number | string | undefined
  icon: LucideIcon
  hint?: string
  tone?: StatTone
}

/** One KPI tile. `value` undefined = still loading. */
export function StatCard({ label, value, icon: Icon, hint, tone = 'default' }: StatCardProps) {
  return (
    <Card size="sm" data-slot="stat-card">
      <CardContent className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-muted-foreground">{label}</p>
          {value === undefined ? (
            <Skeleton className="h-7 w-16" />
          ) : (
            <p className="text-2xl font-semibold tracking-tight tabular-nums">
              {typeof value === 'number' ? value.toLocaleString() : value}
            </p>
          )}
          {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        <span
          aria-hidden
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-lg',
            toneClassName[tone],
          )}
        >
          <Icon className="size-4" />
        </span>
      </CardContent>
    </Card>
  )
}
