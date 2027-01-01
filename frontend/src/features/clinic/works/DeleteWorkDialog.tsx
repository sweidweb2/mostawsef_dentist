import { useState } from 'react'

import { useI18n } from '@/i18n'
import { deleteWork, type Work } from '@/services/works'

import { HoldToDeleteDialog } from '../components/HoldToDeleteDialog'
import { formatPrice } from '../settings/price'
import { useWorkCache } from './useWorkCache'

/** What a work's delete takes with it: its payments, its appointment links, settled days. */
export function WorkDeleteDetails({ work }: { work: Work }) {
  const { t, intl } = useI18n()
  return (
    <span className="flex flex-col gap-2">
      <span>{t('works.deleteConfirm.intro')}</span>
      {work.paymentCount > 0 ? (
        <span className="font-medium text-foreground">
          {t('works.deleteConfirm.payments', {
            count: String(work.paymentCount),
            amount: formatPrice(work.paid, intl),
          })}
        </span>
      ) : null}
      {work.appointmentCount > 0 ? (
        <span className="font-medium text-foreground">
          {t('works.deleteConfirm.appointments', { count: String(work.appointmentCount) })}
        </span>
      ) : null}
      {work.paymentCount > 0 ? <span>{t('works.deleteConfirm.settled')}</span> : null}
    </span>
  )
}

/**
 * Deletes a work for good (items, teeth, payments; its appointments stay, without it) after the
 * typed word and the held button. The API refuses when the payments changed since they were shown.
 */
export function DeleteWorkDialog({
  work,
  open,
  onClose,
  onDeleted,
}: {
  work: Work
  open: boolean
  onClose: () => void
  onDeleted: (work: Work) => void
}) {
  const { t, toastError } = useI18n()
  const syncCache = useWorkCache()
  const [isBusy, setIsBusy] = useState(false)

  async function remove() {
    setIsBusy(true)
    try {
      await deleteWork(work.id, work)
      syncCache(undefined, work.id)
      onDeleted(work)
    } catch (error) {
      // Payments changed since (another window): reload the work so the next try shows them.
      syncCache()
      toastError(error, 'works.toast.deleteFailed')
      onClose()
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <HoldToDeleteDialog
      open={open}
      title={t('works.deleteConfirm.title')}
      description={<WorkDeleteDetails work={work} />}
      confirmLabel={t('works.deleteConfirm.confirm')}
      isBusy={isBusy}
      onConfirm={() => void remove()}
      onCancel={onClose}
    />
  )
}
