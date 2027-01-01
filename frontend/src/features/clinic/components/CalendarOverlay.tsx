import { type ReactNode, useContext, useState } from 'react'

import { CalendarOverlayContext } from './calendarOverlayContext'

/** Wraps the calendar and its side panel, so the panel can reach the host over the calendar. */
export function CalendarOverlayProvider({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  return (
    <CalendarOverlayContext.Provider value={{ host, setHost }}>
      {children}
    </CalendarOverlayContext.Provider>
  )
}

/**
 * The empty host, placed inside the calendar's (relative) column: laid over it, taking no clicks
 * until something is shown in it.
 */
export function CalendarOverlayHost() {
  const api = useContext(CalendarOverlayContext)
  return (
    <div
      ref={api?.setHost}
      data-slot="calendar-overlay"
      className="pointer-events-none absolute inset-0 z-30 [&>*]:pointer-events-auto"
    />
  )
}
