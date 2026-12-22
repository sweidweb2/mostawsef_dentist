/**
 * Postgres `DATE` / `TIME` columns hold the clinic's wall clock. Prisma returns them as UTC
 * `Date`s (`1970-01-01THH:MM:00Z` for times), so they are converted as UTC both ways — never
 * through the local time zone.
 */

/** `YYYY-MM-DD` → `DATE` value. */
export const toDbDate = (date: string) => new Date(`${date}T00:00:00.000Z`)
/** `HH:MM` → `TIME` value. */
export const toDbTime = (time: string) => new Date(`1970-01-01T${time}:00.000Z`)
/** `DATE` value → `YYYY-MM-DD`. */
export const fromDbDate = (value: Date) => value.toISOString().slice(0, 10)
/** `TIME` value → `HH:MM`. */
export const fromDbTime = (value: Date) => value.toISOString().slice(11, 16)
