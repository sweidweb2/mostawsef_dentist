import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import { CLINIC_PATHS, doctorCalendarPath } from '../paths'

/**
 * Where Appointments was left: one doctor's calendar, or the doctors list (nothing remembered).
 * The bottom navigation and `/clinic` open it again, so leaving for another page and coming back
 * returns to the same calendar. UI state only, kept for the browser tab / app window.
 */

/** Only ids the API could have made (cuid-like); anything else stored is ignored. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/

const useLastCalendar = create<{ doctorId: string | null }>()(
  persist(() => ({ doctorId: null as string | null }), {
    name: 'clinic-last-calendar',
    storage: createJSONStorage(() => sessionStorage),
    merge: (persisted, current) => {
      const saved = (persisted as { doctorId?: unknown } | undefined)?.doctorId
      return typeof saved === 'string' && SAFE_ID.test(saved) ? { doctorId: saved } : current
    },
  }),
)

/** A doctor's calendar was opened (call with an id the API returned). */
export function rememberCalendar(doctorId: string) {
  if (SAFE_ID.test(doctorId)) useLastCalendar.setState({ doctorId })
}

/** The doctors list was opened (or the doctor is gone): Appointments opens the list again. */
export function forgetCalendar() {
  useLastCalendar.setState({ doctorId: null })
}

const homePathOf = (doctorId: string | null) =>
  doctorId ? doctorCalendarPath(doctorId) : CLINIC_PATHS.appointments

/** Where Appointments opens: the last doctor's calendar, or the doctors list. */
export const appointmentsHomePath = () => homePathOf(useLastCalendar.getState().doctorId)

/** `appointmentsHomePath()`, re-rendering when it changes (the navigation link). */
export const useAppointmentsHomePath = () => homePathOf(useLastCalendar((s) => s.doctorId))
