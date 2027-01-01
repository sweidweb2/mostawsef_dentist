import { toPage } from '../../../../shared/src/page.js'
import { conflict, notFound } from '../../errors/app-error.js'
import { ActivityActions, type ActivityLogger } from '../activity-logs/index.js'
import type { PatientsRepository, VisitStats } from './patients.repository.js'
import type {
  ListPatientsQuery,
  ListPatientVisitsQuery,
  UpdatePatientBody,
} from './patients.schema.js'
import {
  APPOINTMENT_STATUSES,
  localClock,
  type Patient,
  type PatientDetails,
  type PatientsPage,
  type PatientVisitsPage,
  type PatientVisitSummary,
} from './patients.types.js'

export type PatientsService = {
  list: (query: ListPatientsQuery) => Promise<PatientsPage>
  getById: (id: string) => Promise<PatientDetails>
  listVisits: (id: string, query: ListPatientVisitsQuery) => Promise<PatientVisitsPage>
  update: (id: string, input: UpdatePatientBody) => Promise<Patient>
}

const patientNotFound = () => notFound('Patient not found', 'PATIENT_NOT_FOUND')

/** Zero-fills every status and totals them. */
export function buildVisitSummary(stats: VisitStats): PatientVisitSummary {
  const byStatus = Object.fromEntries(
    APPOINTMENT_STATUSES.map((s) => [s, stats.byStatus[s] ?? 0]),
  ) as PatientVisitSummary['byStatus']
  return {
    total: Object.values(byStatus).reduce((sum, n) => sum + n, 0),
    byStatus,
    firstVisit: stats.firstCompleted,
    lastVisit: stats.lastCompleted,
    nextVisit: stats.nextPending,
  }
}

/** Patients are created from the appointment form; here they are read and corrected. */
export function createPatientsService(
  repository: PatientsRepository,
  /** Activity engine (omitted in unit tests). Ids and field names only, never patient data. */
  activity?: ActivityLogger,
  /**
   * Settles past pending appointments before visit stats are read (`completePast` of the
   * appointments module), so "next visit" / "last visit" never lag behind the clock.
   */
  settle: () => Promise<unknown> = async () => 0,
  /** Clock for "upcoming appointments" (the clinic's local time). */
  clock: () => Date = () => new Date(),
): PatientsService {
  return {
    async list(query) {
      await settle()
      const { items, total } = await repository.findPage(query)
      return toPage(items, total, query)
    },

    // The existence check runs alongside the reads (one round-trip, not two): an unknown id just
    // gets empty stats / an empty page, which are dropped for the 404.
    async getById(id) {
      await settle()
      const [patient, stats, balance] = await Promise.all([
        repository.findById(id),
        repository.visitStats(id),
        repository.balance(id),
      ])
      if (!patient) throw patientNotFound()
      return { ...patient, visits: buildVisitSummary(stats), balance }
    },

    async listVisits(id, query) {
      await settle()
      const [patient, { items, total }] = await Promise.all([
        repository.findById(id),
        repository.findVisitsPage(id, query),
      ])
      if (!patient) throw patientNotFound()
      return toPage(items, total, query)
    },

    async update(id, input) {
      const updated = await repository.update(id, input, localClock(clock()))
      if (!updated) throw patientNotFound()
      if (updated === 'file-number-taken') {
        throw conflict(
          'A patient with this file number already exists',
          'PATIENT_FILE_NUMBER_TAKEN',
        )
      }
      if ('upcoming' in updated) {
        throw conflict(
          `This patient has upcoming appointments (${updated.upcoming}). Cancel or delete them before deactivating the patient.`,
          'PATIENT_HAS_UPCOMING',
        )
      }
      await activity?.record({
        action: ActivityActions.PATIENT_UPDATE,
        entity: 'patient',
        entityId: id,
        meta: {
          fields: Object.keys(input),
          ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
        },
      })
      return updated
    },
  }
}
