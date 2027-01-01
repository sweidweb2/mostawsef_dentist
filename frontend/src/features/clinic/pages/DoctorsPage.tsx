import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'

import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { listDoctorOptions } from '@/services/appointments'

import { forgetCalendar } from '../appointments/lastCalendar'
import { currentWeekRange } from '../appointments/prefetch'
import { fetchRange } from '../appointments/rangeCache'
import { doctorCalendarPath, scheduleForOf } from '../paths'

const initialsOf = (name: string) =>
  name
    .replace(/^dr\.?\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('')

/**
 * Clinic · Appointments: a card per doctor, each opening that doctor's calendar
 * (`AppointmentsPage`). Arriving from a patient's "New appointment", the chosen doctor's calendar
 * opens with the new appointment for that patient.
 */
export function DoctorsPage() {
  const { t } = useI18n()
  useDocumentTitle(t('appointments.title'))
  const location = useLocation()
  const navigate = useNavigate()
  const scheduleFor = scheduleForOf(location.state)
  // Back on the list: Appointments opens here again (not the last doctor's calendar).
  useEffect(() => forgetCalendar(), [])

  const doctors = useQuery({
    queryKey: queryKeys.doctors.options(),
    queryFn: ({ signal }) => listDoctorOptions(signal),
  })
  // This week's appointments, counted per doctor (the route loader has started the request,
  // and the calendar opens on the same week from the same cache).
  const week = currentWeekRange()
  const appointments = useQuery({
    queryKey: [...queryKeys.appointments.all, 'week-counts', week.from, week.to],
    queryFn: () => fetchRange(week),
  })
  const countOf = (doctorId: string) =>
    appointments.data?.filter((a) => a.doctorId === doctorId).length

  return (
    <PageContainer>
      <PageHeader
        title={t('appointments.doctorsPage.title')}
        description={
          scheduleFor
            ? t('appointments.doctorsPage.scheduleFor', { name: scheduleFor.fullName })
            : t('appointments.doctorsPage.description')
        }
      />
      <AsyncState
        error={doctors.isError ? doctors.error : undefined}
        onRetry={() => void doctors.refetch()}
      >
        {doctors.isPending ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-20" />
            ))}
          </div>
        ) : doctors.data?.length ? (
          <ul
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
            aria-label={t('appointments.doctorsPage.title')}
          >
            {doctors.data.map((d) => {
              const count = countOf(d.id)
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    // The patient to schedule goes along to the doctor's calendar.
                    onClick={() =>
                      void navigate(doctorCalendarPath(d.id), { state: location.state })
                    }
                    className="flex w-full items-center gap-3 rounded-xl border border-border bg-card p-4 text-start transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <Avatar size="lg">
                      <AvatarFallback>{initialsOf(d.name)}</AvatarFallback>
                    </Avatar>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate font-medium">{d.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {/* A blank line until the week's count arrives (no jump). */}
                        {count === undefined
                          ? ' '
                          : t('appointments.doctorsPage.thisWeek', { count: String(count) })}
                      </span>
                    </span>
                    <ChevronRight
                      aria-hidden
                      className="size-4 text-muted-foreground rtl:-scale-x-100"
                    />
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t('appointments.noDoctorsYet')}</p>
        )}
      </AsyncState>
    </PageContainer>
  )
}
