import { useSyncExternalStore } from 'react'

import { CLINIC_PATHS, doctorCalendarPath } from '../paths'

/**
 * Where Appointments was left: one doctor's calendar, or the doctors list (nothing remembered).
 * The bottom navigation and `/clinic` open it again, so leaving for another page and coming back
 * returns to the same calendar. Kept for the browser tab / app window (sessionStorage) and in
 * memory, so reads during render cost nothing.
 */
const STORAGE_KEY = 'clinic.appointments.doctorId'

/** Only ids the API could have made (cuid-like); anything else stored is ignored. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/

const listeners = new Set<() => void>()

function read(): string | null {
  try {
    const value = sessionStorage.getItem(STORAGE_KEY)
    return value && SAFE_ID.test(value) ? value : null
  } catch {
    return null
  }
}

let current: string | null = read()

function set(next: string | null) {
  if (next === current) return
  current = next
  try {
    if (next) sessionStorage.setItem(STORAGE_KEY, next)
    else sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage blocked: the memory copy still works for this session.
  }
  listeners.forEach((notify) => notify())
}

/** A doctor's calendar was opened (call with an id the API returned). */
export function rememberCalendar(doctorId: string) {
  if (SAFE_ID.test(doctorId)) set(doctorId)
}

/** The doctors list was opened (or the doctor is gone): Appointments opens the list again. */
export function forgetCalendar() {
  set(null)
}

/** Where Appointments opens: the last doctor's calendar, or the doctors list. */
export function appointmentsHomePath(): string {
  return current ? doctorCalendarPath(current) : CLINIC_PATHS.appointments
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => listeners.delete(notify)
}

/** `appointmentsHomePath()`, re-rendering when it changes (the navigation link). */
export function useAppointmentsHomePath(): string {
  return useSyncExternalStore(subscribe, appointmentsHomePath, appointmentsHomePath)
}
