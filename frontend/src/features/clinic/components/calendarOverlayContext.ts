import { createContext, useContext } from 'react'

/**
 * Where a big view opened from the calendar's side panel (e.g. a work's tooth chart) goes: an
 * element laid over the calendar, the same size, so the panel stays usable beside it. Screens
 * without a calendar have no host; their views open as dialogs instead.
 */
export type CalendarOverlayApi = {
  host: HTMLElement | null
  setHost: (host: HTMLElement | null) => void
}

export const CalendarOverlayContext = createContext<CalendarOverlayApi | null>(null)

/** The element over the calendar to portal into, or null (no calendar on this screen). */
export function useCalendarOverlayHost(): HTMLElement | null {
  return useContext(CalendarOverlayContext)?.host ?? null
}
