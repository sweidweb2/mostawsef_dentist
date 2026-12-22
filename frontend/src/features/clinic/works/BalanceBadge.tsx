import { cn } from 'cn'

import { Badge } from '@/components/ui/badge'
import { useI18n } from '@/i18n'
import type { Work } from '@/services/works'

import { formatPrice } from '../settings/price'
import { BALANCE_TONE } from './balance'

/** What is left on a work: "$40" to pay (yellow), "Refund $10" (blue), or "Paid". */
export function BalanceBadge({ work, className }: { work: Work; className?: string }) {
  const { t, intl } = useI18n()
  const tone = BALANCE_TONE[work.balance]
  const label =
    work.balance === 'settled'
      ? t('works.balance.settled')
      : `${t(`works.balance.${work.balance}`)} ${formatPrice(Math.abs(work.remaining), intl)}`
  return (
    <Badge
      variant={work.balance === 'settled' ? 'secondary' : 'outline'}
      className={cn(tone.badge, className)}
    >
      {label}
    </Badge>
  )
}
