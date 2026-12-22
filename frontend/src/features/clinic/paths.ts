/** Base path of the public clinic area (no sign-in — see `ClinicLayout`). */
export const CLINIC_HOME = '/clinic'

/** Clinic pages (bottom navigation). `CLINIC_HOME` opens the first one. */
export const CLINIC_PATHS = {
  appointments: `${CLINIC_HOME}/appointments`,
  patients: `${CLINIC_HOME}/patients`,
  accounting: `${CLINIC_HOME}/accounting`,
  works: `${CLINIC_HOME}/works`,
  analytics: `${CLINIC_HOME}/analytics`,
  settings: `${CLINIC_HOME}/settings`,
} as const

/** Details page of one patient. */
export const patientPath = (id: string) => `${CLINIC_PATHS.patients}/${encodeURIComponent(id)}`
