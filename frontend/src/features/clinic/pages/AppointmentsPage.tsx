import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'

import {
  AppCalendar,
  type DateSelectInfo,
  type EventClickInfo,
  type EventInput,
} from '@/components/calendar'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { listDoctorOptions } from '@/services/appointments'
import type {
  CalendarBlockInput,
  CalendarBlockOccurrence,
  CalendarBlockScope,
  CalendarBlockUpdate,
} from '@/services/calendarBlocks'

import type {
  AppointmentDialogState,
  AppointmentFormValues,
} from '../appointments/AppointmentDialog'
import { nextHalfHourSlot, sameDay, slotOf } from '../appointments/slots'
import { STATUS_META, toDateKey } from '../appointments/status'
import {
  type CalendarAppointment,
  isTempId,
  useAppointments,
} from '../appointments/useAppointments'
import { type EntryType, EntryTypeTabs } from '../calendar-blocks/EntryTypeTabs'
import { MoveBlockDialog } from '../calendar-blocks/MoveBlockDialog'
import type { TimeBlockDialogState } from '../calendar-blocks/TimeBlockDialog'
import { useCalendarBlocks } from '../calendar-blocks/useCalendarBlocks'
import { scheduleForOf } from '../paths'

/** The dialog (form, patient picker, works panel) loads on first open, not with the calendar. */
const loadDialog = () => import('../appointments/AppointmentDialog')
const AppointmentDialog = lazy(() => loadDialog().then((m) => ({ default: m.AppointmentDialog })))
const loadBlockDialog = () => import('../calendar-blocks/TimeBlockDialog')
const TimeBlockDialog = lazy(() => loadBlockDialog().then((m) => ({ default: m.TimeBlockDialog })))

/** Minimal shape of FullCalendar's event in click / drop / resize callbacks. */
type CalendarEvent = { extendedProps: Record<string, unknown> }
type MovedEvent = CalendarEvent & { id: string; start: Date | null; end: Date | null }

/** The block day a calendar event draws (undefined for an appointment). */
const occurrenceOf = (event: CalendarEvent) =>
  event.extendedProps.occurrence as CalendarBlockOccurrence | undefined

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

/** Free time is green-tinted, unavailable time grey; both quieter than appointments. */
const BLOCK_COLORS = {
  FREE: { backgroundColor: 'rgb(13 148 136 / 0.16)', borderColor: '#0d9488' },
  UNAVAILABLE: { backgroundColor: 'rgb(107 114 128 / 0.2)', borderColor: '#6b7280' },
} as const

function toBlockEvent(o: CalendarBlockOccurrence, kindLabel: string): EventInput {
  const { block } = o
  const name = block.title ?? kindLabel
  return {
    // Unique per day; never equal to an appointment id (those have no `:`).
    id: `block:${block.id}:${o.date}`,
    title: block.doctor ? `${name} · ${block.doctor.name}` : name,
    start: `${o.date}T${block.startTime}`,
    end: `${o.date}T${block.endTime}`,
    ...BLOCK_COLORS[block.kind],
    textColor: 'var(--foreground)',
    classNames: ['calendar-block', 'border-dashed'],
    extendedProps: { occurrence: o },
  }
}

/** Static calendar options, hoisted so a page re-render hands FullCalendar the same objects. */
const HEADER_TOOLBAR = {
  start: 'prev,next today',
  center: 'title add',
  end: 'dayGridMonth,timeGridWeek,timeGridDay,listWeek',
}
// The week/day grids show the whole day (scrolled to 8:00), so an appointment at any time the
// form accepts is drawn — one outside the grid would still block its doctor, unseen.
type Span = { start: Date; end: Date; allDay: boolean }
// Appointments live within one day and end by 23:59 (the API has no "24:00").
const eventAllow = (span: Span) => sameDay(span.start, span.end)
const selectAllow = (span: Span) => span.allDay || sameDay(span.start, span.end)

const pickPatient = (p: { id: string; fullName: string; fileNumber: string | null }) => ({
  id: p.id,
  fullName: p.fullName,
  fileNumber: p.fileNumber,
})

/** Clinic · Appointments — FullCalendar with optimistic create / edit / drag / resize / delete. */
export function AppointmentsPage() {
  const { t } = useI18n()
  useDocumentTitle(t('appointments.title'))
  const { items, status, range, showRange, create, update, remove } = useAppointments()
  const blocks = useCalendarBlocks(range)
  const [blockDialog, setBlockDialog] = useState<TimeBlockDialogState>(null)
  /** The date / times typed in the open "new" window, kept when switching its form. */
  const typedSlot = useRef<{ date: string; startTime: string; endTime: string } | null>(null)
  // A repeating block dragged / resized: asks which of its events move (Cancel puts it back).
  const [pendingMove, setPendingMove] = useState<{
    occurrence: CalendarBlockOccurrence
    slot: { date: string; startTime: string; endTime: string }
    revert: () => void
  } | null>(null)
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

  const events = useMemo(
    () => [
      ...blocks.occurrences.map((o) => toBlockEvent(o, t(`calendarBlocks.kinds.${o.block.kind}`))),
      ...items.map(toEvent),
    ],
    [items, blocks.occurrences, t],
  )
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
    void loadBlockDialog()
  }, [])

  const { update: updateBlock } = blocks
  const onMove = useCallback(
    (event: MovedEvent, revert: () => void) => {
      if (!event.start || !event.end) return
      const occurrence = occurrenceOf(event)
      if (occurrence) {
        const slot = slotOf(event.start, event.end)
        if (occurrence.block.repeat === 'NONE')
          updateBlock(occurrence.block.id, { ...slot, scope: 'all' })
        else setPendingMove({ occurrence, slot, revert })
        return
      }
      void update(event.id, slotOf(event.start, event.end))
    },
    [update, updateBlock],
  )

  function onSelect(info: DateSelectInfo) {
    const slot = info.allDay
      ? { date: toDateKey(info.start), startTime: '09:00', endTime: '09:30' }
      : slotOf(info.start, info.end)
    setDialog({ mode: 'create', ...slot })
  }

  function onEventClick(info: EventClickInfo) {
    const occurrence = occurrenceOf(info.event)
    if (occurrence) {
      setBlockDialog({ mode: 'edit', occurrence })
      return
    }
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

  const appointmentProps = {
    doctors: doctors.data ?? [],
    onClose: () => setDialog(null),
    onSubmit,
    onDelete: (id: string) => {
      void remove(id)
      setDialog(null)
    },
  }
  const blockProps = {
    doctors: doctors.data ?? [],
    onClose: () => setBlockDialog(null),
    onCreate: (input: CalendarBlockInput) => {
      blocks.create(input)
      setBlockDialog(null)
    },
    onUpdate: (id: string, input: CalendarBlockUpdate) => {
      blocks.update(id, input)
      setBlockDialog(null)
    },
    onDelete: (id: string, target: { scope: CalendarBlockScope; date?: string }) => {
      blocks.remove(id, target)
      setBlockDialog(null)
    },
  }

  const isCreating = dialog?.mode === 'create' || blockDialog?.mode === 'create'
  // A closed "new" window forgets its typed times; the next one starts from its own slot.
  useEffect(() => {
    if (!isCreating) typedSlot.current = null
  }, [isCreating])
  function closeCreate() {
    setDialog(null)
    setBlockDialog(null)
  }
  /** Switches the "new" window's form, keeping the date and times typed so far. */
  function switchEntry(type: EntryType) {
    const current =
      dialog?.mode === 'create' ? dialog : blockDialog?.mode === 'create' ? blockDialog : null
    if (!current) return
    const slot = typedSlot.current ?? {
      date: current.date,
      startTime: current.startTime,
      endTime: current.endTime,
    }
    if (type === 'block') {
      setDialog(null)
      setBlockDialog({ mode: 'create', ...slot })
    } else {
      setBlockDialog(null)
      setDialog({ mode: 'create', ...slot })
    }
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
          slotMinTime="00:00:00"
          slotMaxTime="24:00:00"
          scrollTime="08:00:00"
          snapDuration="00:15:00"
          dayMaxEvents
          eventAllow={eventAllow}
          selectAllow={selectAllow}
          datesSet={(info) => showRange({ from: toDateKey(info.start), to: toDateKey(info.end) })}
          select={onSelect}
          eventClick={onEventClick}
          eventDrop={(info) => onMove(info.event, info.revert)}
          eventResize={(info) => onMove(info.event, info.revert)}
        />
      </div>

      {isCreating ? (
        // One window for "new": the switch swaps the form inside it, the window stays open.
        <Dialog open onOpenChange={(open) => !open && closeCreate()}>
          <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md">
            {/* Room for the window's close button at the end of the row. */}
            <div className="pe-8">
              <EntryTypeTabs
                value={dialog?.mode === 'create' ? 'appointment' : 'block'}
                onChange={switchEntry}
              />
            </div>
            <Suspense fallback={null}>
              {dialog?.mode === 'create' ? (
                <AppointmentDialog
                  {...appointmentProps}
                  state={dialog}
                  embedded
                  onSlotChange={(slot) => (typedSlot.current = slot)}
                />
              ) : blockDialog?.mode === 'create' ? (
                <TimeBlockDialog
                  {...blockProps}
                  state={blockDialog}
                  embedded
                  onSlotChange={(slot) => (typedSlot.current = slot)}
                />
              ) : null}
            </Suspense>
          </DialogContent>
        </Dialog>
      ) : null}

      {dialog?.mode === 'edit' ? (
        <Suspense fallback={null}>
          <AppointmentDialog {...appointmentProps} state={dialog} />
        </Suspense>
      ) : null}

      {blockDialog?.mode === 'edit' ? (
        <Suspense fallback={null}>
          <TimeBlockDialog
            {...blockProps}
            key={`${blockDialog.occurrence.block.id}:${blockDialog.occurrence.date}`}
            state={blockDialog}
          />
        </Suspense>
      ) : null}

      <MoveBlockDialog
        open={pendingMove !== null}
        onChoose={(scope: CalendarBlockScope) => {
          if (!pendingMove) return
          const { occurrence, slot } = pendingMove
          // With the occurrence's day, the new date moves "this and following" / "all" as well.
          updateBlock(occurrence.block.id, { ...slot, scope, occurrenceDate: occurrence.date })
          setPendingMove(null)
        }}
        onCancel={() => {
          pendingMove?.revert()
          setPendingMove(null)
        }}
      />
    </div>
  )
}
