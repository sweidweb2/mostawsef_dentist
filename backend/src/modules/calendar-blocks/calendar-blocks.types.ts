export * from '../../../../shared/src/calendar-blocks.js'

import type {
  CalendarBlockKind,
  CalendarBlockRepeat,
  WeekDay,
} from '../../../../shared/src/calendar-blocks.js'

/** A series' own columns, as the service decides them (dates `YYYY-MM-DD`, times `HH:MM`). */
export type CalendarBlockWrite = {
  kind: CalendarBlockKind
  title: string | null
  doctorId: string | null
  date: string
  startTime: string
  endTime: string
  repeat: CalendarBlockRepeat
  interval: number
  weekDays: WeekDay[]
  repeatUntil: string | null
  skipDates: string[]
}
