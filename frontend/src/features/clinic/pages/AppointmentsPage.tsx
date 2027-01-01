import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Plus } from 'lucide-react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'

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
  CalendarBlockInput,
  CalendarBlockOccurrence,
  CalendarBlockScope,
  CalendarBlockUpdate,
} from '@/services/calendarBlocks'

import type { AppointmentFormValues } from '../appointments/AppointmentForm'
import type { CalendarRailState } from '../appointments/CalendarRail'
import { DoctorAppointmentsPanel } from '../appointments/DoctorAppointmentsPanel'
import { forgetCalendar, rememberCalendar } from '../appointments/lastCalendar'
import { nextHalfHourSlot, sameDay, slotOf } from '../appointments/slots'
import { STATUS_META, toDateKey } from '../appointments/status'
import {
  type CalendarAppointment,
  isTempId,
  useAppointments,
} from '../appointments/useAppointments'
import type { EntryType } from '../calendar-blocks/EntryTypeTabs'
import { MoveBlockDialog } from '../calendar-blocks/MoveBlockDialog'
import { useCalendarBlocks } from '../calendar-blocks/useCalendarBlocks'
import { CalendarOverlayHost, CalendarOverlayProvider } from '../components/CalendarOverlay'
import { SidePanel, SidePanelPlaceholder } from '../components/SidePanel'
import { useUnsavedGuard } from '../components/useUnsavedChanges'
import { CLINIC_PATHS, scheduleForOf } from '../paths'

/** The side panel (forms, patient picker, works) loads on first open, not with the calendar. */
const loadRail = () => import('../appointments/CalendarRail')
const CalendarRail = lazy(() => loadRail().then((m) => ({ default: m.CalendarRail })))

/** Minimal shape of FullCalendar's event in click / drop / resize callbacks. */
type CalendarEvent = { extendedProps: Record<string, unknown> }
type MovedEvent = CalendarEvent & { id: string; start: Date | null; end: Date | null }

/** The block day a calendar event draws (undefined for an appointment). */
const occurrenceOf = (event: CalendarEvent) =>
  event.extendedProps.occurrence as CalendarBlockOccurrence | undefined

/**
 * The event shown in the side panel is ringed on the calendar (an inset ring: the theme owns the
 * events' outline, for focus and drag selection).
 */
const SELECTED_CLASS = 'ring-2 ring-inset ring-foreground'
/** FullCalendar v7 takes an event's classes as one `className` string. */
const classesOf = (...names: (string | false | undefined)[]) =>
  names.filter(Boolean).join(' ') || undefined

function toEvent(a: CalendarAppointment, selectedId: string | null): EventInput {
  return {
    id: a.id,
    title: `${a.patient.fullName} · ${a.doctor.name}`,
    start: `${a.date}T${a.startTime}`,
    end: `${a.date}T${a.endTime}`,
    color: STATUS_META[a.status].color,
    // Unsaved creates can't be moved until the server has given them an id.
    editable: !isTempId(a.id),
    className: classesOf(a.optimistic && 'opacity-70', a.id === selectedId && SELECTED_CLASS),
    extendedProps: { status: a.status },
  }
}

/** Free time is green-tinted, unavailable time grey; both quieter than appointments. */
const BLOCK_COLORS = {
  FREE: { backgroundColor: 'rgb(13 148 136 / 0.16)', borderColor: '#0d9488' },
  UNAVAILABLE: { backgroundColor: 'rgb(107 114 128 / 0.2)', borderColor: '#6b7280' },
} as const

/** Unique per day; never equal to an appointment id (those have no `:`). */
const blockEventId = (o: CalendarBlockOccurrence) => `block:${o.block.id}:${o.date}`

function toBlockEvent(
  o: CalendarBlockOccurrence,
  kindLabel: string,
  selectedId: string | null,
): EventInput {
  const { block } = o
  const name = block.title ?? kindLabel
  const id = blockEventId(o)
  return {
    id,
    title: block.doctor ? `${name} · ${block.doctor.name}` : name,
    start: `${o.date}T${block.startTime}`,
    end: `${o.date}T${block.endTime}`,
    ...BLOCK_COLORS[block.kind],
    textColor: 'var(--foreground)',
    className: classesOf('calendar-block', id === selectedId && SELECTED_CLASS),
    extendedProps: { occurrence: o },
  }
}

type Slot = { date: string; startTime: string; endTime: string }

/** Id of the "being created" event; never equal to a saved one (appointments have no `:`). */
const DRAFT_EVENT_ID = 'draft:new'
const isDateKey = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v)
const isTime = (v: string) => /^\d{2}:\d{2}$/.test(v)

/**
 * The slot of the entry being created, drawn in a light pastel while the side panel
 * completes it (it follows the times typed there). Not draggable: it is only a marker.
 */
function toDraftEvent(slot: Slot, title: string): EventInput | null {
  const { date, startTime, endTime } = slot
  // Half-typed or backwards times draw nothing until they make a slot again.
  if (!isDateKey(date) || !isTime(startTime) || !isTime(endTime) || startTime >= endTime) {
    return null
  }
  return {
    id: DRAFT_EVENT_ID,
    title,
    start: `${date}T${startTime}`,
    end: `${date}T${endTime}`,
    // A pale tint of the appointment blue (the theme mixes it with the background), faded.
    color: '#a5b4fc',
    textColor: 'var(--foreground)',
    editable: false,
    className: 'calendar-draft opacity-70',
  }
}

/** Static calendar options, hoisted so a page re-render hands FullCalendar the same objects. */
const HEADER_TOOLBAR = {
  start: 'back prev,next today',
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

/**
 * Clinic · Appointments of one doctor (`/appointments/:doctorId`, opened from `DoctorsPage`) —
 * FullCalendar with optimistic create / edit / drag / resize / delete.
 * Selecting a slot or an event opens it in the side panel beside the calendar (no dialog); the
 * calendar stays usable, and selecting another event swaps the panel's content.
 */
export function AppointmentsPage() {
  const { t } = useI18n()
  useDocumentTitle(t('appointments.title'))
  const unsaved = useUnsavedGuard()
  /** Numbers each new-entry opening, so a new slot starts a fresh form. */
  const createSeq = useRef(0)
  /**
   * The date / times typed in the open "new" entry (by its `key`): kept when switching its form,
   * and drawn on the calendar as it changes.
   */
  const [typed, setTyped] = useState<{ key: number; slot: Slot } | null>(null)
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
  // The doctor whose calendar this is (the doctors page opens it; the back button returns there).
  const doctorId = useParams<'doctorId'>().doctorId ?? ''
  // This doctor's appointments: the API sends no one else's.
  const { items, status, range, showRange, create, update, remove } = useAppointments(doctorId)
  // The API sends only what this doctor's calendar shows: their blocks and the whole clinic's.
  const blocks = useCalendarBlocks(range, doctorId)
  // Arriving from a patient's "New appointment" button: open the panel with that patient chosen.
  const [rail, setRail] = useState<CalendarRailState | null>(() => {
    const patient = scheduleForOf(location.state)
    return patient
      ? {
          entry: 'appointment',
          mode: 'create',
          key: 0,
          ...nextHalfHourSlot(),
          patient,
          doctorId,
        }
      : null
  })
  // Consume the request so a reload or back/forward doesn't open the panel again.
  useEffect(() => {
    if (scheduleForOf(location.state)) {
      void navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
    }
  }, [location, navigate])

  const { guard } = unsaved
  /** Shows `next` in the panel, after asking about unsaved edits of what it shows now. */
  const openRail = useCallback((next: CalendarRailState) => guard(() => setRail(next)), [guard])
  const openCreate = useCallback(
    (slot: { date: string; startTime: string; endTime: string }) =>
      openRail({
        entry: 'appointment',
        mode: 'create',
        key: ++createSeq.current,
        ...slot,
        // The calendar shows one doctor: a new appointment starts with them.
        doctorId,
      }),
    [openRail, doctorId],
  )
  const closeRail = useCallback(() => guard(() => setRail(null)), [guard])
  const closeRailNow = useCallback(() => setRail(null), [])

  // Escape anywhere on the page (the calendar too, not only in the panel) lets go of what the panel
  // shows — a new slot or a selected entry — asking first about unsaved edits. Escape in a popup
  // (a select, a date picker, a confirmation) closes only that popup.
  const isRailOpen = rail !== null
  useEffect(() => {
    if (!isRailOpen) return
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]'))
        return
      if (document.querySelector('[role="alertdialog"], [role="dialog"][data-open]')) return
      closeRail()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [isRailOpen, closeRail])

  const selectedId =
    rail?.mode === 'edit'
      ? rail.entry === 'appointment'
        ? rail.appointment.id
        : blockEventId(rail.occurrence)
      : null
  // The "new" entry's slot: as typed in the panel, else the one it opened with.
  const draftSlot: Slot | null =
    rail?.mode === 'create'
      ? typed?.key === rail.key
        ? typed.slot
        : { date: rail.date, startTime: rail.startTime, endTime: rail.endTime }
      : null
  const draftTitle =
    rail?.entry === 'block' ? t('calendarBlocks.newBlock') : t('appointments.newAppointment')
  const draftEvent = useMemo(
    () => (draftSlot ? toDraftEvent(draftSlot, draftTitle) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the slot's fields, not its object
    [draftSlot?.date, draftSlot?.startTime, draftSlot?.endTime, draftTitle],
  )
  // The doctor's appointments, and the free time that is theirs or the whole clinic's.
  const events = useMemo(
    () => [
      ...blocks.occurrences.map((o) =>
        toBlockEvent(o, t(`calendarBlocks.kinds.${o.block.kind}`), selectedId),
      ),
      ...items.map((a) => toEvent(a, selectedId)),
      ...(draftEvent ? [draftEvent] : []),
    ],
    [items, blocks.occurrences, t, selectedId, draftEvent],
  )
  /** The doctor's appointments on the dates on screen (the empty panel lists them). */
  const inView = useMemo(
    () => (range ? items.filter((a) => a.date >= range.from && a.date < range.to) : []),
    [items, range],
  )
  // The doctor's name: from the active doctors, else (inactive since) from their appointments.
  const doctorName =
    doctors.data?.find((d) => d.id === doctorId)?.name ?? items[0]?.doctor.name ?? ''
  // Appointments reopens this calendar after a visit to another page — only for a doctor the API
  // lists (an unknown or inactive one sends Appointments back to the doctors list).
  const isListedDoctor = doctors.data ? doctors.data.some((d) => d.id === doctorId) : null
  useEffect(() => {
    if (isListedDoctor === null) return
    if (isListedDoctor) rememberCalendar(doctorId)
    else forgetCalendar()
  }, [isListedDoctor, doctorId])
  const backToDoctors = useCallback(
    () => guard(() => void navigate(CLINIC_PATHS.appointments)),
    [guard, navigate],
  )
  const buttons = useMemo(
    () => ({
      back: {
        hint: t('appointments.doctorsPage.back'),
        display: 'icon' as const,
        iconContent: () => <ArrowLeft className="size-5 rtl:-scale-x-100" aria-hidden />,
        click: backToDoctors,
      },
      add: {
        hint: t('appointments.newAppointment'),
        display: 'icon' as const,
        iconContent: () => <Plus className="size-5" aria-hidden />,
        click: () => openCreate(nextHalfHourSlot()),
      },
    }),
    [t, openCreate, backToDoctors],
  )

  // Warm the panel's code once the calendar is up, so the first click opens it at once.
  useEffect(() => {
    void loadRail()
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
    info.view.calendar.unselect()
    openCreate(slot)
  }

  function onEventClick(info: EventClickInfo) {
    if (info.event.id === DRAFT_EVENT_ID) return
    const occurrence = occurrenceOf(info.event)
    if (occurrence) {
      if (selectedId !== blockEventId(occurrence)) {
        openRail({ entry: 'block', mode: 'edit', occurrence })
      }
      return
    }
    const appointment = items.find((a) => a.id === info.event.id)
    if (!appointment || isTempId(appointment.id) || appointment.id === selectedId) return
    openRail({ entry: 'appointment', mode: 'edit', appointment })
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
    if (rail?.entry === 'appointment' && rail.mode === 'edit' && values.patient) {
      // A saved appointment stays in the panel, showing what was saved.
      void update(
        rail.appointment.id,
        { ...slotAndDetails, patientId: values.patient.id },
        { patient: pickPatient(values.patient), doctor: values.doctor },
      )
      return
    }
    if (values.newPatient) {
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
    setRail(null)
  }

  // The panel's code still loading: its title and an outline of the details.
  const railPlaceholder = (
    <SidePanel label={t('appointments.rail.label')} empty>
      <SidePanelPlaceholder
        title={t('appointments.rail.emptyTitle')}
        hint={t('appointments.rail.emptyHint')}
      />
    </SidePanel>
  )
  // Nothing chosen: the doctor's appointments on screen. Desktop only — on a phone the panel
  // shows once something is chosen.
  const doctorRail = (
    <SidePanel label={t('appointments.rail.label')} empty>
      <DoctorAppointmentsPanel
        doctorName={doctorName}
        appointments={inView}
        onOpenAppointment={(appointment) =>
          openRail({ entry: 'appointment', mode: 'edit', appointment })
        }
      />
    </SidePanel>
  )

  /** Switches the "new" entry's form, keeping the date and times typed so far. */
  function switchEntry(type: EntryType) {
    if (rail?.mode !== 'create' || !draftSlot) return
    const slot = draftSlot
    setRail(
      type === 'block'
        ? { entry: 'block', mode: 'create', key: rail.key, ...slot }
        : {
            entry: 'appointment',
            mode: 'create',
            key: rail.key,
            ...slot,
            doctorId,
          },
    )
  }

  return (
    // Edge to edge: pinned to the top, left and right of the window and to the top of the clinic's
    // fixed bottom bar (h-16 + the safe-area inset), with no padding.
    <div className="fixed inset-x-0 top-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] flex flex-col">
      <h1 className="sr-only">{t('appointments.title')}</h1>
      {/*
       * Calendar + side panel. The panel is always there on desktop (empty until something is
       * chosen) and on the physical right in both languages (the clinic's choice), so the row is
       * reversed in RTL; below `md` it shows only when filled, covering the calendar full width.
       */}
      <CalendarOverlayProvider>
        <div className="relative flex min-h-0 flex-1 rtl:flex-row-reverse">
          {/* The calendar's grids scroll without showing a scrollbar (wheel, touch, keyboard). Big
            views opened from the side panel (a work's tooth chart) cover it, same size. */}
          <div
            className="relative min-h-0 min-w-0 flex-1 [&_*]:[scrollbar-width:none] [&_*::-webkit-scrollbar]:hidden"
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
              datesSet={(info) =>
                showRange({ from: toDateKey(info.start), to: toDateKey(info.end) })
              }
              select={onSelect}
              eventClick={onEventClick}
              eventDrop={(info) => onMove(info.event, info.revert)}
              eventResize={(info) => onMove(info.event, info.revert)}
            />
            <CalendarOverlayHost />
          </div>

          {rail
            ? unsaved.provider(
                <Suspense fallback={railPlaceholder}>
                  <CalendarRail
                    state={rail}
                    appointments={items}
                    doctors={doctors.data ?? []}
                    onClose={closeRail}
                    onCloseNow={closeRailNow}
                    onSubmitAppointment={onSubmit}
                    onDeleteAppointment={(id) => {
                      void remove(id)
                      setRail(null)
                    }}
                    onCreateBlock={(input: CalendarBlockInput) => {
                      blocks.create(input)
                      setRail(null)
                    }}
                    onUpdateBlock={(id: string, input: CalendarBlockUpdate) => {
                      blocks.update(id, input)
                      setRail(null)
                    }}
                    onDeleteBlock={(id, target: { scope: CalendarBlockScope; date?: string }) => {
                      blocks.remove(id, target)
                      setRail(null)
                    }}
                    onSwitchEntry={switchEntry}
                    onSlotChange={(slot) =>
                      rail.mode === 'create' && setTyped({ key: rail.key, slot })
                    }
                  />
                </Suspense>,
              )
            : doctorRail}
        </div>
      </CalendarOverlayProvider>

      {unsaved.dialog}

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
