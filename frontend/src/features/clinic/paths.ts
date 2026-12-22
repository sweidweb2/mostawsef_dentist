/** Base path of the public clinic area (no sign-in — see `ClinicLayout`). */
export const CLINIC_HOME = '/clinic'

/** Clinic pages (bottom navigation). `CLINIC_HOME` opens the first one. */
export const CLINIC_PATHS = {
  appointments: `${CLINIC_HOME}/appointments`,
  doctors: `${CLINIC_HOME}/doctors`,
  analytics: `${CLINIC_HOME}/analytics`,
  settings: `${CLINIC_HOME}/settings`,
} as const
