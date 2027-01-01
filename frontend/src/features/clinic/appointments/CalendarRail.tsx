import type { ReactNode } from 'react'

import { useI18n } from '@/i18n'
import type { DoctorOption, PatientOption } from '@/services/appointments'
import type {
  CalendarBlockInput,
  CalendarBlockOccurrence,
  CalendarBlockScope,
  CalendarBlockUpdate,
} from '@/services/calendarBlocks'

import { type EntryType, EntryTypeTabs } from '../calendar-blocks/EntryTypeTabs'
import { TimeBlockForm } from '../calendar-blocks/TimeBlockForm'
import { SidePanel } from '../components/SidePanel'
import { AppointmentForm, type AppointmentFormValues } from './AppointmentForm'
import type { CalendarAppointment } from './useAppointments'

type Slot = { date: string; startTime: string; endTime: string }

/**
 * What the calendar's side panel shows. A new entry has a `key` per opening (a new slot starts a
 * fresh form). An appointment shows its latest copy on the calendar, or the one it was opened
 * with when the calendar has moved to other dates.
 */
export type CalendarRailState =
  | (Slot & {
      entry: 'appointment'
      mode: 'create'
      key: number
      patient?: PatientOption
      doctorId?: string
    })
  | { entry: 'appointment'; mode: 'edit'; appointment: CalendarAppointment }
  | (Slot & { entry: 'block'; mode: 'create'; key: number })
  | { entry: 'block'; mode: 'edit'; occurrence: CalendarBlockOccurrence }

type CalendarRailProps = {
  state: CalendarRailState
  /** The appointments on screen (an edited one is looked up here by id). */
  appointments: CalendarAppointment[]
  doctors: DoctorOption[]
  /** X / Escape: the page asks about unsaved edits first. */
  onClose: () => void
  /** Cancel / after a save: closes at once. */
  onCloseNow: () => void
  onSubmitAppointment: (values: AppointmentFormValues) => void
  onDeleteAppointment: (id: string) => void
  onCreateBlock: (input: CalendarBlockInput) => void
  onUpdateBlock: (id: string, input: CalendarBlockUpdate) => void
  onDeleteBlock: (id: string, target: { scope: CalendarBlockScope; date?: string }) => void
  /** A new entry's appointment / free time switch. */
  onSwitchEntry: (type: EntryType) => void
  /** A new entry's date / times as typed, kept across the switch. */
  onSlotChange: (slot: Slot) => void
}

/**
 * The appointments page's one side panel: a new appointment or free time (with the switch
 * between them), an appointment's details (edited in place), or a time block. Each content is
 * keyed by what it shows, so selecting another event swaps it while the panel stays open.
 */
export function CalendarRail({
  state,
  appointments,
  doctors,
  onClose,
  onCloseNow,
  onSubmitAppointment,
  onDeleteAppointment,
  onCreateBlock,
  onUpdateBlock,
  onDeleteBlock,
  onSwitchEntry,
  onSlotChange,
}: CalendarRailProps) {
  const { t } = useI18n()
  const tabs =
    state.mode === 'create' ? (
      <EntryTypeTabs value={state.entry} onChange={onSwitchEntry} />
    ) : undefined

  let content: ReactNode
  if (state.entry === 'appointment') {
    const formState =
      state.mode === 'create'
        ? state
        : {
            mode: 'edit' as const,
            appointment:
              appointments.find((a) => a.id === state.appointment.id) ?? state.appointment,
          }
    content = (
      <AppointmentForm
        key={state.mode === 'create' ? `new:${state.key}` : state.appointment.id}
        state={formState}
        doctors={doctors}
        onClose={onClose}
        onCancel={onCloseNow}
        onSubmit={onSubmitAppointment}
        onDelete={onDeleteAppointment}
        onSlotChange={state.mode === 'create' ? onSlotChange : undefined}
        headerExtra={tabs}
        // The calendar is one doctor's: its appointments stay theirs.
        lockDoctor
      />
    )
  } else {
    content = (
      <TimeBlockForm
        key={
          state.mode === 'create'
            ? `new:${state.key}`
            : `${state.occurrence.block.id}:${state.occurrence.date}`
        }
        state={state}
        doctors={doctors}
        onClose={onClose}
        onCancel={onCloseNow}
        onCreate={onCreateBlock}
        onUpdate={onUpdateBlock}
        onDelete={onDeleteBlock}
        onSlotChange={state.mode === 'create' ? onSlotChange : undefined}
        headerExtra={tabs}
      />
    )
  }

  return (
    <SidePanel label={t('appointments.rail.label')} onClose={onClose}>
      {content}
    </SidePanel>
  )
}
