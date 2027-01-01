import { useState } from 'react'
import { ListPlus, Pencil, Plus, X } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/i18n'
import { type AppointmentWork, removeAppointmentWork, visitRefusal } from '@/services/visits'

import { SidePanelSection } from '../components/SidePanel'
import { formatPrice } from '../settings/price'
import { BalanceBadge } from '../works/BalanceBadge'
import { useWorkCache } from '../works/useWorkCache'
import { workTitle } from '../works/workItems'
import type { CalendarAppointment } from './useAppointments'

type AppointmentWorksProps = {
  appointment: CalendarAppointment
  works: AppointmentWork[]
  /** The work created in this appointment, if any: more items go on it. */
  ownWork: AppointmentWork | null
  isLoading: boolean
  /** Link an existing work or create one (a step of the panel). */
  onAdd: () => void
  /** Opens a work's edit step (also "Add items to this visit's work"). */
  onEdit: (workId: string) => void
  /** A work was removed from the appointment (the list is patched, not reloaded). */
  onRemoved: (workId: string) => void
  /** The open appointment's works list (left out of the reload: patched by `onRemoved`). */
  listKey: readonly unknown[]
  /** Its section is the one the panel shows. */
  active: boolean
  /** The section's id (the section nav points at it). */
  panelId: string
}

/**
 * The works done in this appointment: each opens its edit step or leaves the appointment. Until
 * the visit has its own work, "Add work" links or creates one; after that, more items go on the
 * visit's work ("Add items"), and "Add work" links another one or creates a separate bill.
 */
export function AppointmentWorks({
  appointment,
  works,
  ownWork,
  isLoading,
  onAdd,
  onEdit,
  onRemoved,
  listKey,
  active,
  panelId,
}: AppointmentWorksProps) {
  const { t, intl, toastError } = useI18n()
  const syncCache = useWorkCache()
  const [removingId, setRemovingId] = useState<string | null>(null)
  const refusal = visitRefusal({ status: appointment.status, visitCount: works.length })

  async function remove(work: AppointmentWork) {
    setRemovingId(work.id)
    try {
      await removeAppointmentWork(appointment.id, work.id)
      onRemoved(work.id)
      // The work's timeline and other lists change with the link; this list is patched.
      syncCache(undefined, undefined, listKey)
    } catch (error) {
      toastError(error, 'appointments.works.toast.removeFailed')
    } finally {
      setRemovingId(null)
    }
  }

  return (
    <SidePanelSection
      id={panelId}
      active={active}
      title={t('appointments.works.title')}
      actions={
        <div className="flex flex-wrap justify-end gap-2">
          {ownWork ? (
            <Button type="button" size="sm" onClick={() => onEdit(ownWork.id)}>
              <ListPlus aria-hidden />
              {t('appointments.works.addItems')}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refusal !== null}
            onClick={onAdd}
          >
            <Plus aria-hidden />
            {t('appointments.works.add')}
          </Button>
        </div>
      }
    >
      {isLoading ? (
        <Skeleton className="h-10 w-full" />
      ) : works.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('appointments.works.none')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {works.map((work) => {
            const name = workTitle(work)
            return (
              <li
                key={work.id}
                data-work={work.id}
                className="flex items-center gap-2 px-3 py-2 text-sm"
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium" dir="auto">
                      {name}
                    </span>
                    {work.id === ownWork?.id ? (
                      <Badge variant="secondary">{t('appointments.works.own')}</Badge>
                    ) : null}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {work.doctor.name} · {formatPrice(work.total, intl)}
                  </span>
                </div>
                <BalanceBadge work={work} />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('appointments.works.edit', { name })}
                  title={t('appointments.works.edit', { name })}
                  onClick={() => onEdit(work.id)}
                >
                  <Pencil aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('appointments.works.remove', { name })}
                  title={t('appointments.works.remove', { name })}
                  disabled={removingId !== null}
                  onClick={() => void remove(work)}
                >
                  <X aria-hidden />
                </Button>
              </li>
            )
          })}
        </ul>
      )}

      {refusal ? (
        <p className="text-xs text-muted-foreground">
          {refusal === 'appointment-closed'
            ? t('appointments.works.closed')
            : t('appointments.works.limit')}
        </p>
      ) : null}
    </SidePanelSection>
  )
}
