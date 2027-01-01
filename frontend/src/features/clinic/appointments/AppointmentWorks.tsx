import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { removeAppointmentWork, visitRefusal } from '@/services/visits'
import type { Work } from '@/services/works'

import { SidePanelSection } from '../components/SidePanel'
import { formatPrice } from '../settings/price'
import { BalanceBadge } from '../works/BalanceBadge'
import { workTitle } from '../works/workItems'
import type { CalendarAppointment } from './useAppointments'

type AppointmentWorksProps = {
  appointment: CalendarAppointment
  works: Work[]
  isLoading: boolean
  /** The "Add work" step is open. */
  isAdding: boolean
  onAdd: () => void
  /** Its section is the one the panel shows. */
  active: boolean
  /** The section's id (the section nav points at it). */
  panelId: string
}

/** The works done in this appointment, each removable; "Add work" opens its own panel step. */
export function AppointmentWorks({
  appointment,
  works,
  isLoading,
  isAdding,
  onAdd,
  active,
  panelId,
}: AppointmentWorksProps) {
  const { t, intl, toastError } = useI18n()
  const queryClient = useQueryClient()
  const [removingId, setRemovingId] = useState<string | null>(null)
  const refusal = visitRefusal({ status: appointment.status, visitCount: works.length })

  async function remove(work: Work) {
    setRemovingId(work.id)
    try {
      await removeAppointmentWork(appointment.id, work.id)
      await queryClient.invalidateQueries({ queryKey: queryKeys.visits.list(appointment.id) })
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
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={refusal !== null || isAdding}
          onClick={onAdd}
        >
          <Plus aria-hidden />
          {t('appointments.works.add')}
        </Button>
      }
    >
      {isLoading ? (
        <Skeleton className="h-10 w-full" />
      ) : works.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('appointments.works.none')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {works.map((work) => (
            <li key={work.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{workTitle(work)}</span>
                <span className="text-xs text-muted-foreground">
                  {work.doctor.name} · {formatPrice(work.total, intl)}
                </span>
              </div>
              <BalanceBadge work={work} />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t('appointments.works.remove', { name: workTitle(work) })}
                title={t('appointments.works.remove', { name: workTitle(work) })}
                disabled={removingId !== null}
                onClick={() => void remove(work)}
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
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
