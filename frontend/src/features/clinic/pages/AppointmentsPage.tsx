import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'

import {
  AppCalendar,
  type DateSelectInfo,
  type EventClickInfo,
  type EventInput,
} from '@/components/calendar'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { listDoctorOptions } from '@/services/appointments'

import type {
  AppointmentDialogState,
  AppointmentFormValues,
} from '../appointments/AppointmentDialog'
import { STATUS_META, toDateKey, toTimeKey } from '../appointments/status'
import {
  type CalendarAppointment,
  isTempId,
  useAppointments,
} from '../appointments/useAppointments'
import { scheduleForOf } from '../paths'

/** The dialog (form, patient picker, works panel) loads on first open, not with the calendar. */
const loadDialog = () => import('../appointments/AppointmentDialog')
const AppointmentDialog = lazy(() => loadDialog().then((m) => ({ default: m.AppointmentDialog })))

/** Minimal shape of FullCalendar's event in drop / resize callbacks. */
type MovedEvent = { id: string; start: Date | null; end: Date | null }

/** A slot the API accepts: start and end on the same day. */
function slotOf(start: Date, end: Date) {
  return { date: toDateKey(start), startTime: toTimeKey(start), endTime: toTimeKey(end) }
}
const sameDay = (start: Date, end: Date) => toDateKey(start) === toDateKey(end)

function toEvent(a: CalendarAppointment): EventInput {
  return {
    id: a.id,
    title: `${a.patient.fullName} · ${a.doctor.name}`,
    start: `${a.date}T${a.startTime}`,
    end: `${a.date}T${a.endTime}`,
    color: STATUS_META[a.status].color,
    // Unsaved creates can't be moved until the server has given them an id.
    editable: !isTempId(a.id),
    className: a.optimistic ? 'opacity-70' : undefined,
    extendedProps: { status: a.status },
  }
}

/** Next round half hour from now, for the "New appointment" button. */
function nextHalfHourSlot() {
  const start = new Date()
  start.setSeconds(0, 0)
  start.setMinutes(start.getMinutes() < 30 ? 30 : 60)
  const end = new Date(start.getTime() + 30 * 60_000)
  return sameDay(start, end)
    ? slotOf(start, end)
    : { date: toDateKey(start), startTime: '09:00', endTime: '09:30' }
}

/** Static calendar options, hoisted so a page re-render hands FullCalendar the same objects. */
const HEADER_TOOLBAR = {
  start: 'prev,next today',
  center: 'title add',
  end: 'dayGridMonth,timeGridWeek,timeGridDay,listWeek',
}
type Span = { start: Date; end: Date; allDay: boolean }
// Appointments live within one day.
const eventAllow = (span: Span) => sameDay(span.start, new Date(span.end.getTime() - 1))
const selectAllow = (span: Span) =>
  span.allDay || sameDay(span.start, new Date(span.end.getTime() - 1))

const pickPatient = (p: { id: string; fullName: string; fileNumber: string }) => ({
  id: p.id,
  fullName: p.fullName,
  fileNumber: p.fileNumber,
})

/** Clinic · Appointments — FullCalendar with optimistic create / edit / drag / resize / delete. */
export function AppointmentsPage() {
  const { t } = useI18n()
  useDocumentTitle(t('appointments.title'))
  const { items, status, showRange, create, update, remove } = useAppointments()
  const doctors = useQuery({
    queryKey: queryKeys.doctors.options(),
    queryFn: ({ signal }) => listDoctorOptions(signal),
  })
  const location = useLocation()
  const navigate = useNavigate()
  // Arriving from a patient's "New appointment" button: open the dialog with that patient chosen.
  const [dialog, setDialog] = useState<AppointmentDialogState>(() => {
    const patient = scheduleForOf(location.state)
    return patient ? { mode: 'create', ...nextHalfHourSlot(), patient } : null
  })
  // Consume the request so a reload or back/forward doesn't open the dialog again.
  useEffect(() => {
    if (scheduleForOf(location.state)) {
      void navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
    }
  }, [location, navigate])

  const events = useMemo(() => items.map(toEvent), [items])
  const buttons = useMemo(
    () => ({
      add: {
        hint: t('appointments.newAppointment'),
        display: 'icon' as const,
        iconContent: () => <Plus className="size-5" aria-hidden />,
        click: () => setDialog({ mode: 'create', ...nextHalfHourSlot() }),
      },
    }),
    [t],
  )

  // Warm the dialog's code once the calendar is up, so the first click opens it at once.
  useEffect(() => {
    void loadDialog()
  }, [])

  const onMove = useCallback(
    (event: MovedEvent) => {
      if (!event.start || !event.end) return
      void update(event.id, slotOf(event.start, event.end))
    },
    [update],
  )

  function onSelect(info: DateSelectInfo) {
    const slot = info.allDay
      ? { date: toDateKey(info.start), startTime: '09:00', endTime: '09:30' }
      : slotOf(info.start, info.end)
    setDialog({ mode: 'create', ...slot })
  }

  function onEventClick(info: EventClickInfo) {
    const appointment = items.find((a) => a.id === info.event.id)
    if (appointment && !isTempId(appointment.id)) setDialog({ mode: 'edit', appointment })
  }

  function onSubmit(values: AppointmentFormValues) {
    const slotAndDetails = {
      date: values.date,
      startTime: values.startTime,
      endTime: values.endTime,
      doctorId: values.doctor.id,
      status: values.status,
      notes: values.notes,
    }
    if (dialog?.mode === 'edit' && values.patient) {
      void update(
        dialog.appointment.id,
        { ...slotAndDetails, patientId: values.patient.id },
        { patient: pickPatient(values.patient), doctor: values.doctor },
      )
    } else if (values.newPatient) {
      // New patient: the API creates them first, then the appointment.
      void create(
        { ...slotAndDetails, newPatient: values.newPatient },
        {
          patient: {
            id: '',
            fullName: values.newPatient.fullName,
            fileNumber: values.newPatient.fileNumber,
          },
          doctor: values.doctor,
        },
      )
    } else if (values.patient) {
      void create(
        { ...slotAndDetails, patientId: values.patient.id },
        { patient: pickPatient(values.patient), doctor: values.doctor },
      )
    }
    setDialog(null)
  }

  return (
    // Edge to edge: pinned to the top, left and right of the window and to the top of the clinic's
    // fixed bottom bar (h-16 + the safe-area inset), with no padding.
    <div className="fixed inset-x-0 top-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] flex flex-col">
      <h1 className="sr-only">{t('appointments.title')}</h1>
      <div
        className="min-h-0 flex-1"
        data-testid="appointments-calendar"
        aria-busy={status === 'loading'}
      >
        <AppCalendar
          height="100%"
          initialView="timeGridWeek"
          headerToolbar={HEADER_TOOLBAR}
          buttons={buttons}
          events={events}
          editable
          selectable
          selectMirror
          nowIndicator
          allDaySlot={false}
          slotMinTime="07:00:00"
          slotMaxTime="23:00:00"
          scrollTime="08:00:00"
          snapDuration="00:15:00"
          dayMaxEvents
          eventAllow={eventAllow}
          selectAllow={selectAllow}
          datesSet={(info) => showRange({ from: toDateKey(info.start), to: toDateKey(info.end) })}
          select={onSelect}
          eventClick={onEventClick}
          eventDrop={(info) => onMove(info.event)}
          eventResize={(info) => onMove(info.event)}
        />
      </div>

      {dialog ? (
        <Suspense fallback={null}>
          <AppointmentDialog
            state={dialog}
            doctors={doctors.data ?? []}
            onClose={() => setDialog(null)}
            onSubmit={onSubmit}
            onDelete={(id) => {
              void remove(id)
              setDialog(null)
            }}
          />
        </Suspense>
      ) : null}
    </div>
  )
}
