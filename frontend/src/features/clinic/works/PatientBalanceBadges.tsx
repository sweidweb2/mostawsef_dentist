import { cn } from 'cn'

import { Badge } from '@/components/ui/badge'
import { useI18n } from '@/i18n'
import type { PatientBalance } from '@/services/patients'

import { formatPrice } from '../settings/price'
import { BALANCE_TONE } from './balance'

/** "Owes $40" (yellow) and/or "Refund $10" (blue); nothing when the patient is settled. */
export function PatientBalanceBadges({
  balance,
  className,
}: {
  balance: PatientBalance
  className?: string
}) {
  const { t, intl } = useI18n()
  if (balance.due <= 0 && balance.refund <= 0) return null
  return (
    <span className={cn('inline-flex flex-wrap gap-1 align-middle', className)}>
      {balance.due > 0 ? (
        <Badge variant="outline" className={BALANCE_TONE.due.badge}>
          {t('patients.owes', { amount: formatPrice(balance.due, intl) })}
        </Badge>
      ) : null}
      {balance.refund > 0 ? (
        <Badge variant="outline" className={BALANCE_TONE.refund.badge}>
          {t('patients.refund', { amount: formatPrice(balance.refund, intl) })}
        </Badge>
      ) : null}
    </span>
  )
}
