import { toPage } from '../../../../shared/src/page.js'
import { notFound } from '../../errors/app-error.js'
import { APPOINTMENT_STATUSES } from '../appointments/appointments.status.js'
import type { PatientsRepository, VisitStats } from './patients.repository.js'
import type { ListPatientsQuery, ListPatientVisitsQuery } from './patients.schema.js'
import type {
  PatientDetails,
  PatientsPage,
  PatientVisitsPage,
  PatientVisitSummary,
} from './patients.types.js'

export type PatientsService = {
  list: (query: ListPatientsQuery) => Promise<PatientsPage>
  getById: (id: string) => Promise<PatientDetails>
  listVisits: (id: string, query: ListPatientVisitsQuery) => Promise<PatientVisitsPage>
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

/** Read-only: patients are created from the appointment form. */
export function createPatientsService(repository: PatientsRepository): PatientsService {
  return {
    async list(query) {
      const { items, total } = await repository.findPage(query)
      return toPage(items, total, query)
    },

    // The existence check runs alongside the reads (one round-trip, not two): an unknown id just
    // gets empty stats / an empty page, which are dropped for the 404.
    async getById(id) {
      const [patient, stats, balance] = await Promise.all([
        repository.findById(id),
        repository.visitStats(id),
        repository.balance(id),
      ])
      if (!patient) throw patientNotFound()
      return { ...patient, visits: buildVisitSummary(stats), balance }
    },

    async listVisits(id, query) {
      const [patient, { items, total }] = await Promise.all([
        repository.findById(id),
        repository.findVisitsPage(id, query),
      ])
      if (!patient) throw patientNotFound()
      return toPage(items, total, query)
    },
  }
}
