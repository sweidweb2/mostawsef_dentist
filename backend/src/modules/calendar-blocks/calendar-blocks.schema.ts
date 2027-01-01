import { z } from 'zod'

import {
  CALENDAR_BLOCK_KINDS,
  CALENDAR_BLOCK_REPEATS,
  CALENDAR_BLOCK_SCOPES,
  MAX_REPEAT_INTERVAL,
} from '../../../../shared/src/calendar-blocks.js'
import { idParamsSchema, idSchema, isoDateSchema, optionalText } from '../_shared/fields.schema.js'

const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Time must be HH:MM (24h)' })

/** Week days 0 (Sunday) … 6 (Saturday), each once. */
const weekDaysSchema = z
  .array(z.number().int().min(0).max(6))
  .max(7)
  .refine((days) => new Set(days).size === days.length, { message: 'Each week day once' })

export const calendarBlockIdParamsSchema = idParamsSchema

/**
 * Visible calendar range, `to` exclusive — the same cap as the appointments list. `doctorId`: only
 * the blocks a doctor's calendar shows (theirs and the whole clinic's); omitted = every block.
 */
export const listCalendarBlocksQuerySchema = z
  .object({ from: isoDateSchema, to: isoDateSchema, doctorId: idSchema.optional() })
  .refine((q) => q.from < q.to, { message: '`from` must be before `to`', path: ['to'] })
  .refine((q) => Date.parse(q.to) - Date.parse(q.from) <= 92 * 86_400_000, {
    message: 'Range is limited to 92 days',
    path: ['to'],
  })

/**
 * A block's days stay within sensible years: the repeat rule walks the days of a series, so a
 * year like 9999 would make every edit slow.
 */
const blockDateSchema = isoDateSchema.refine((d) => d >= '2000-01-01' && d <= '2100-12-31', {
  message: 'Date must be between 2000 and 2100',
})

const fields = {
  kind: z.enum(CALENDAR_BLOCK_KINDS),
  title: optionalText(120),
  /** null / absent = the whole clinic. */
  doctorId: idSchema.nullish(),
  date: blockDateSchema,
  startTime: timeSchema,
  endTime: timeSchema,
  repeat: z.enum(CALENDAR_BLOCK_REPEATS),
  /** Every N days / weeks / months / years. */
  interval: z.number().int().min(1).max(MAX_REPEAT_INTERVAL),
  weekDays: weekDaysSchema,
  /** Last day (inclusive); null = forever. */
  repeatUntil: blockDateSchema.nullable(),
}

const endAfterStart = (v: { startTime?: string; endTime?: string }) =>
  !v.startTime || !v.endTime || v.endTime > v.startTime

export const createCalendarBlockBodySchema = z
  .object({
    ...fields,
    kind: fields.kind.default('FREE'),
    repeat: fields.repeat.default('NONE'),
    interval: fields.interval.default(1),
    weekDays: fields.weekDays.default([]),
    repeatUntil: fields.repeatUntil.optional().default(null),
  })
  .refine(endAfterStart, { message: 'End time must be after start time', path: ['endTime'] })

/**
 * Edit of a block. On a repeating one `scope` says which occurrences: the clicked one
 * (`occurrenceDate`), it and the ones after it, or all. A once-only block is always `all`.
 * With `occurrenceDate`, `date` is the day that occurrence moves to: for "this and following" /
 * "all" the series moves by as many days. Without it, `date` is the series' first day.
 */
export const updateCalendarBlockBodySchema = z
  .object({
    kind: fields.kind.optional(),
    // `.optional()` keeps an absent title absent (bare `optionalText` turns it into null).
    title: fields.title.optional(),
    doctorId: fields.doctorId,
    date: fields.date.optional(),
    startTime: fields.startTime.optional(),
    endTime: fields.endTime.optional(),
    repeat: fields.repeat.optional(),
    interval: fields.interval.optional(),
    weekDays: fields.weekDays.optional(),
    repeatUntil: fields.repeatUntil.optional(),
    scope: z.enum(CALENDAR_BLOCK_SCOPES).default('all'),
    occurrenceDate: blockDateSchema.optional(),
  })
  .refine((v) => v.scope === 'all' || v.occurrenceDate !== undefined, {
    message: 'occurrenceDate is required for this scope',
    path: ['occurrenceDate'],
  })
  .refine(endAfterStart, { message: 'End time must be after start time', path: ['endTime'] })

/** Delete of a block: the whole series, or (repeating) one occurrence / it and the following. */
export const deleteCalendarBlockQuerySchema = z
  .object({
    scope: z.enum(CALENDAR_BLOCK_SCOPES).default('all'),
    date: isoDateSchema.optional(),
  })
  .refine((v) => v.scope === 'all' || v.date !== undefined, {
    message: 'date is required for this scope',
    path: ['date'],
  })

export type ListCalendarBlocksQuery = z.infer<typeof listCalendarBlocksQuerySchema>
export type CreateCalendarBlockBody = z.infer<typeof createCalendarBlockBodySchema>
export type UpdateCalendarBlockBody = z.infer<typeof updateCalendarBlockBodySchema>
export type DeleteCalendarBlockQuery = z.infer<typeof deleteCalendarBlockQuerySchema>
