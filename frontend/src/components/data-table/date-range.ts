import { endOfDay, format, isValid, parse, startOfDay } from 'date-fns'

const DAY_FORMAT = 'yyyy-MM-dd'

/** `yyyy-MM-dd` (URL form) → local Date, or undefined when missing/invalid. */
export function parseDay(value: string | undefined): Date | undefined {
  if (!value) return undefined
  const date = parse(value, DAY_FORMAT, new Date())
  return isValid(date) ? date : undefined
}

export function formatDay(date: Date | undefined): string | undefined {
  return date ? format(date, DAY_FORMAT) : undefined
}

/** Local whole-day range → ISO instants for the API (`from` start of day, `to` end of day). */
export function dayRangeToIso(from: string | undefined, to: string | undefined) {
  const fromDate = parseDay(from)
  const toDate = parseDay(to)
  return {
    from: fromDate ? startOfDay(fromDate).toISOString() : undefined,
    to: toDate ? endOfDay(toDate).toISOString() : undefined,
  }
}
