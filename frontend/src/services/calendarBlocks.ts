import type {
  CalendarBlock,
  CalendarBlockKind,
  CalendarBlockOccurrence,
  CalendarBlockRepeat,
  CalendarBlockScope,
  WeekDay,
} from '@shared/calendar-blocks'

import { apiRequest } from './api'
import { withId } from './url'

export type {
  CalendarBlock,
  CalendarBlockKind,
  CalendarBlockOccurrence,
  CalendarBlockRepeat,
  CalendarBlockScope,
  WeekDay,
} from '@shared/calendar-blocks'

export type CalendarBlockInput = {
  kind: CalendarBlockKind
  title: string | null
  /** null = the whole clinic. */
  doctorId: string | null
  date: string
  startTime: string
  endTime: string
  repeat: CalendarBlockRepeat
  /** Every N days / weeks / months / years (1 = every one). */
  interval: number
  weekDays: WeekDay[]
  repeatUntil: string | null
}

/** On a repeating block, `scope` + `occurrenceDate` say which occurrences change. */
export type CalendarBlockUpdate = Partial<CalendarBlockInput> & {
  scope: CalendarBlockScope
  occurrenceDate?: string
}

const BASE = '/calendar-blocks'

/** Every day a block shows on in `from <= date < to` (the visible calendar range). */
/** The blocks of `[from, to)`; with `doctorId`, only theirs and the whole clinic's. */
export async function listCalendarBlocks(
  { from, to, doctorId }: { from: string; to: string; doctorId?: string },
  signal?: AbortSignal,
): Promise<CalendarBlockOccurrence[]> {
  const query = new URLSearchParams({ from, to, ...(doctorId ? { doctorId } : {}) }).toString()
  const { data } = await apiRequest<{ data: CalendarBlockOccurrence[] }>(`${BASE}?${query}`, {
    signal,
  })
  return data
}

export function createCalendarBlock(input: CalendarBlockInput): Promise<CalendarBlock> {
  return apiRequest<CalendarBlock>(BASE, { method: 'POST', body: JSON.stringify(input) })
}

export function updateCalendarBlock(
  id: string,
  input: CalendarBlockUpdate,
): Promise<CalendarBlock> {
  return apiRequest<CalendarBlock>(withId(BASE, id), {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export function deleteCalendarBlock(
  id: string,
  target: { scope: CalendarBlockScope; date?: string },
): Promise<void> {
  const query = new URLSearchParams(
    target.date ? { scope: target.scope, date: target.date } : { scope: target.scope },
  ).toString()
  return apiRequest<void>(`${withId(BASE, id)}?${query}`, { method: 'DELETE' })
}
