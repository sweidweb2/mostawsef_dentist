import type { AppointmentWorks, CreateVisitInput, VisitResult } from '@shared/visits'

import { apiRequest } from './api'
import { withId } from './url'

export type {
  AppointmentWork,
  AppointmentWorks,
  CreateVisitInput,
  VisitResult,
} from '@shared/visits'
export { MAX_VISITS_PER_APPOINTMENT, visitRefusal } from '@shared/visits'

/** Works of one appointment: `/appointments/:id/visits`. */
const visitsUrl = (appointmentId: string) => `${withId('/appointments', appointmentId)}/visits`

export function listAppointmentWorks(appointmentId: string, signal?: AbortSignal) {
  return apiRequest<AppointmentWorks>(visitsUrl(appointmentId), { signal })
}

/**
 * Links an existing work, or creates the appointment's own work (a second one only with
 * `separate`). Payments are recorded on the work itself.
 */
export function addAppointmentWork(appointmentId: string, input: CreateVisitInput) {
  return apiRequest<VisitResult>(visitsUrl(appointmentId), {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

/** Unlinks the work from the appointment (the work itself stays). */
export function removeAppointmentWork(appointmentId: string, workId: string) {
  return apiRequest<void>(withId(visitsUrl(appointmentId), workId), { method: 'DELETE' })
}
