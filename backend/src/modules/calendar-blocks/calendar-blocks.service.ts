import { notFound, validationError } from '../../errors/app-error.js'
import { ActivityActions, type ActivityLogger } from '../activity-logs/index.js'
import type {
  BlockPlan,
  CalendarBlocksRepository,
  DoctorMissing,
} from './calendar-blocks.repository.js'
import type {
  CreateCalendarBlockBody,
  DeleteCalendarBlockQuery,
  ListCalendarBlocksQuery,
  UpdateCalendarBlockBody,
} from './calendar-blocks.schema.js'
import {
  addDays,
  type CalendarBlock,
  type CalendarBlockOccurrence,
  type CalendarBlockWrite,
  canShiftWeekly,
  daysBetween,
  isPresetWeekDays,
  occurrenceDates,
  type WeekDay,
} from './calendar-blocks.types.js'

export type CalendarBlocksService = {
  /** Every day a block shows on in `[from, to)`, by day then start time. */
  list: (query: ListCalendarBlocksQuery) => Promise<CalendarBlockOccurrence[]>
  create: (input: CreateCalendarBlockBody) => Promise<CalendarBlock>
  /** The block the edited occurrence now belongs to (a new one when split off). */
  update: (id: string, input: UpdateCalendarBlockBody) => Promise<CalendarBlock>
  remove: (id: string, query: DeleteCalendarBlockQuery) => Promise<void>
}

type Changes = Omit<UpdateCalendarBlockBody, 'scope' | 'occurrenceDate'>

const blockNotFound = () => notFound('Calendar block not found', 'CALENDAR_BLOCK_NOT_FOUND')
const doctorNotFound = () => validationError('Doctor not found', { field: 'doctorId' })
const doctorInactive = () => validationError('This doctor is inactive', { field: 'doctorId' })

const toWrite = (block: CalendarBlock): CalendarBlockWrite => ({
  kind: block.kind,
  title: block.title,
  doctorId: block.doctor?.id ?? null,
  date: block.date,
  startTime: block.startTime,
  endTime: block.endTime,
  repeat: block.repeat,
  interval: block.interval,
  weekDays: block.weekDays,
  repeatUntil: block.repeatUntil,
  skipDates: block.skipDates,
})

/** `base` with the given fields replaced (undefined = unchanged; null clears). */
function merge(base: CalendarBlockWrite, changes: Changes): CalendarBlockWrite {
  return {
    kind: changes.kind ?? base.kind,
    title: changes.title === undefined ? base.title : changes.title,
    doctorId: changes.doctorId === undefined ? base.doctorId : changes.doctorId,
    date: changes.date ?? base.date,
    startTime: changes.startTime ?? base.startTime,
    endTime: changes.endTime ?? base.endTime,
    repeat: changes.repeat ?? base.repeat,
    interval: changes.interval ?? base.interval,
    weekDays: (changes.weekDays as WeekDay[] | undefined) ?? base.weekDays,
    repeatUntil: changes.repeatUntil === undefined ? base.repeatUntil : changes.repeatUntil,
    skipDates: base.skipDates,
  }
}

/**
 * The series as stored: week days only for WEEKLY (at least one), no end or skipped days for a
 * once-only block, skipped days inside the series, the end not before the first day.
 */
function normalize(write: CalendarBlockWrite): CalendarBlockWrite {
  if (write.endTime <= write.startTime) {
    throw validationError('End time must be after start time', { field: 'endTime' })
  }
  if (write.repeat === 'NONE') {
    return { ...write, interval: 1, weekDays: [], repeatUntil: null, skipDates: [] }
  }
  const weekDays =
    write.repeat === 'WEEKLY' ? [...new Set(write.weekDays)].sort((a, b) => a - b) : []
  if (write.repeat === 'WEEKLY' && weekDays.length === 0) {
    throw validationError('Choose at least one week day', { field: 'weekDays' })
  }
  if (write.repeatUntil !== null && write.repeatUntil < write.date) {
    throw validationError('The repeat must end on or after its first day', {
      field: 'repeatUntil',
    })
  }
  const skipDates = [...new Set(write.skipDates)]
    .filter((d) => d >= write.date && (write.repeatUntil === null || d <= write.repeatUntil))
    .sort()
  return { ...write, weekDays, skipDates }
}

/** A series with an end and no day left in it is deleted rather than kept empty. */
function keepOrDelete(write: CalendarBlockWrite): BlockPlan {
  const normal = normalize(write)
  const empty =
    normal.repeatUntil !== null &&
    occurrenceDates(normal, normal.date, addDays(normal.repeatUntil, 1)).length === 0
  return empty ? { delete: true } : { update: normal }
}

function assertOccurs(block: CalendarBlock, day: string) {
  if (occurrenceDates(block, day, addDays(day, 1)).length === 0) {
    throw validationError('The block does not occur on this day', { field: 'occurrenceDate' })
  }
}

/** Whether the series occurs on any day before `day` (else `day` is its first occurrence). */
const occursBefore = (block: CalendarBlock, day: string) =>
  occurrenceDates(block, block.date, day).length > 0

/**
 * The series moved by `days` (an occurrence dragged or re-dated for this-and-following / all):
 * its first day, skipped days and end move with it, and its week days turn with it — except the
 * repeat fields the edit sets itself (`sent`), which are taken as given.
 */
function shift(write: CalendarBlockWrite, days: number, sent: Changes): CalendarBlockWrite {
  if (days === 0) return write
  // "Every work day" / "every weekend" stay what they are: only the first day moves. Any other
  // set of days turns with the moved occurrence (Mon + Wed moved a day → Tue + Thu).
  const turns =
    write.repeat === 'WEEKLY' &&
    sent.weekDays === undefined &&
    !(write.interval === 1 && isPresetWeekDays(write.weekDays))
  if (turns && !canShiftWeekly(write, days)) {
    throw validationError(
      'This series can only be moved within its week: change only this one, or edit its days',
      { field: 'date' },
    )
  }
  return {
    ...write,
    date: addDays(write.date, days),
    weekDays: turns
      ? write.weekDays.map((d) => ((((d + days) % 7) + 7) % 7) as WeekDay)
      : write.weekDays,
    repeatUntil:
      sent.repeatUntil !== undefined || write.repeatUntil === null
        ? write.repeatUntil
        : addDays(write.repeatUntil, days),
    skipDates: write.skipDates.map((d) => addDays(d, days)),
  }
}

/** The repeat fields don't apply to one occurrence: it becomes a once-only block. */
const once = {
  repeat: 'NONE' as const,
  interval: 1,
  weekDays: [] as WeekDay[],
  repeatUntil: null,
  skipDates: [] as string[],
}

export function createCalendarBlocksService(
  repository: CalendarBlocksRepository,
  /** Activity engine (omitted in unit tests). Ids and scopes only. */
  activity?: ActivityLogger,
): CalendarBlocksService {
  /**
   * The chosen doctor exists and is active. An edit may keep the doctor the block already has
   * even if they were deactivated since (`keep` is checked against the row under the lock).
   */
  async function doctorCheck(doctorId: string | null | undefined) {
    if (!doctorId) return { inactive: false }
    const state = await repository.doctorState(doctorId)
    if (state === 'missing') throw doctorNotFound()
    return { inactive: state === 'inactive' }
  }

  function found<T>(result: T | DoctorMissing | null): T {
    if (result === null) throw blockNotFound()
    if (result === 'doctor-missing') throw doctorNotFound()
    return result
  }

  return {
    async list({ from, to, doctorId }) {
      const blocks = await repository.findInRange(from, to, doctorId)
      return blocks
        .flatMap((block) => occurrenceDates(block, from, to).map((date) => ({ date, block })))
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) || a.block.startTime.localeCompare(b.block.startTime),
        )
    },

    async create(input) {
      if ((await doctorCheck(input.doctorId)).inactive) throw doctorInactive()
      const write = normalize({
        kind: input.kind,
        title: input.title,
        doctorId: input.doctorId ?? null,
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        repeat: input.repeat,
        interval: input.interval,
        weekDays: input.weekDays as WeekDay[],
        repeatUntil: input.repeatUntil,
        skipDates: [],
      })
      const created = found(await repository.create(write))
      await activity?.record({
        action: ActivityActions.CALENDAR_BLOCK_CREATE,
        entity: 'calendar-block',
        entityId: created.id,
        meta: { kind: created.kind, repeat: created.repeat },
      })
      return created
    },

    async update(id, input) {
      const { scope, occurrenceDate, ...changes } = input
      if (Object.values(changes).every((v) => v === undefined)) {
        throw validationError('At least one field is required')
      }
      const doctor = await doctorCheck(changes.doctorId)
      let applied: 'all' | 'this' | 'following' = 'all'
      const result = found(
        await repository.apply(id, (current) => {
          if (doctor.inactive && changes.doctorId !== current.doctor?.id) throw doctorInactive()
          const base = toWrite(current)
          applied = current.repeat === 'NONE' ? 'all' : scope
          // Without an occurrence, `date` is the series' new first day.
          if (applied === 'all' && (current.repeat === 'NONE' || !occurrenceDate)) {
            return { update: normalize(merge(base, changes)) }
          }

          const day = occurrenceDate!
          assertOccurs(current, day)
          // With one, `date` is where that occurrence goes: the series moves by as many days.
          const { date: newDay, ...rest } = changes
          const moveBy = newDay === undefined ? 0 : daysBetween(day, newDay)
          if (applied === 'all') {
            return { update: normalize(shift(merge(base, rest), moveBy, rest)) }
          }
          if (applied === 'this') {
            // Taken out of the series and written as a once-only block (moved if `date` given).
            return {
              ...keepOrDelete({ ...base, skipDates: [...base.skipDates, day] }),
              create: normalize({ ...merge(base, changes), ...once, date: changes.date ?? day }),
            }
          }
          // This and following: the series ends the day before; a new one starts on the day
          // (moved with the occurrence), keeping the skipped days from there on.
          const tail = {
            ...merge(base, rest),
            date: day,
            skipDates: base.skipDates.filter((d) => d >= day),
          }
          const next = shift(tail, moveBy, rest)
          if (!occursBefore(current, day)) return { update: normalize(next) }
          return {
            update: normalize({ ...base, repeatUntil: addDays(day, -1) }),
            create: normalize(next),
          }
        }),
      )
      const block = result.created ?? result.updated
      if (!block) throw blockNotFound()
      await activity?.record({
        action: ActivityActions.CALENDAR_BLOCK_UPDATE,
        entity: 'calendar-block',
        entityId: id,
        meta: {
          scope: applied,
          fields: Object.keys(changes),
          ...(result.created ? { createdId: result.created.id } : {}),
        },
      })
      return block
    },

    async remove(id, { scope, date }) {
      let applied: 'all' | 'this' | 'following' = 'all'
      found(
        await repository.apply(id, (current) => {
          applied = current.repeat === 'NONE' ? 'all' : scope
          if (applied === 'all') return { delete: true }
          const day = date!
          assertOccurs(current, day)
          const base = toWrite(current)
          if (applied === 'this')
            return keepOrDelete({ ...base, skipDates: [...base.skipDates, day] })
          return occursBefore(current, day)
            ? keepOrDelete({ ...base, repeatUntil: addDays(day, -1) })
            : { delete: true }
        }),
      )
      await activity?.record({
        action: ActivityActions.CALENDAR_BLOCK_DELETE,
        entity: 'calendar-block',
        entityId: id,
        meta: { scope: applied },
      })
    },
  }
}
