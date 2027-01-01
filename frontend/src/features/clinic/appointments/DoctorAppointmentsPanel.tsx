import { dateOfKey } from '@shared/dates'

import { useI18n } from '@/i18n'

import { SidePanelBody, SidePanelHeader } from '../components/SidePanel'
import { STATUS_META } from './status'
import type { CalendarAppointment } from './useAppointments'

type DoctorAppointmentsPanelProps = {
  /** The doctor whose calendar this is. */
  doctorName: string
  /** The doctor's appointments on the dates on screen. */
  appointments: CalendarAppointment[]
  onOpenAppointment: (appointment: CalendarAppointment) => void
}

/**
 * The calendar side panel when nothing is chosen: the doctor's appointments on the dates on
 * screen, in time order, each opening its details.
 */
export function DoctorAppointmentsPanel({
  doctorName,
  appointments,
  onOpenAppointment,
}: DoctorAppointmentsPanelProps) {
  const { t, formatDate } = useI18n()
  const sorted = [...appointments].sort((a, b) =>
    `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`),
  )

  return (
    <>
      <SidePanelHeader
        title={doctorName}
        description={t('appointments.doctorsPanel.count', { count: String(sorted.length) })}
      />
      <SidePanelBody>
        {sorted.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('appointments.doctorsPanel.none')}</p>
        ) : (
          <ul
            className="flex flex-col divide-y divide-border rounded-lg border border-border"
            aria-label={t('appointments.doctorsPanel.inView')}
          >
            {sorted.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => onOpenAppointment(a)}
                  className="flex w-full items-center gap-3 px-3 py-2 text-start transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: STATUS_META[a.status].color }}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{a.patient.fullName}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatDate(dateOfKey(a.date), {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                      })}{' '}
                      · <bdi dir="ltr">{`${a.startTime}–${a.endTime}`}</bdi> ·{' '}
                      {t(`appointmentStatus.${a.status}`)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </SidePanelBody>
    </>
  )
}
