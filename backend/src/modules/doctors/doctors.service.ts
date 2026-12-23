import { toPage } from '../../../../shared/src/page.js'
import { conflict, notFound } from '../../errors/app-error.js'
import { ActivityActions, type ActivityLogger } from '../activity-logs/index.js'
import { emptyStatusCounts } from '../appointments/appointments.status.js'
import type { DoctorsRepository } from './doctors.repository.js'
import type {
  CreateDoctorBody,
  DoctorStatsQuery,
  ListDoctorsQuery,
  UpdateDoctorBody,
} from './doctors.schema.js'
import {
  type AppointmentCountRow,
  type Doctor,
  type DoctorMonthStats,
  type DoctorsMonthStats,
  type DoctorsPage,
} from './doctors.types.js'

export type DoctorsService = {
  list: (query: ListDoctorsQuery) => Promise<DoctorsPage>
  create: (input: CreateDoctorBody) => Promise<Doctor>
  update: (id: string, input: UpdateDoctorBody) => Promise<Doctor>
  remove: (id: string) => Promise<void>
  monthStats: (query: DoctorStatsQuery) => Promise<DoctorsMonthStats>
}

const doctorNotFound = () => notFound('Doctor not found', 'DOCTOR_NOT_FOUND')

const pad = (n: number) => String(n).padStart(2, '0')

/** `YYYY-MM` → first day of the month, first day of the next one, and its length. */
export function monthRange(month: string): { from: string; to: string; daysInMonth: number } {
  const [year, mon] = month.split('-').map(Number) as [number, number]
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate()
  const next = mon === 12 ? `${year + 1}-01` : `${year}-${pad(mon + 1)}`
  return { from: `${month}-01`, to: `${next}-01`, daysInMonth }
}

/** Folds `(doctor, day, status)` buckets into one zero-filled series per status per doctor. */
export function buildMonthStats(
  rows: readonly AppointmentCountRow[],
  daysInMonth: number,
): DoctorMonthStats[] {
  const byDoctor = new Map<string, DoctorMonthStats>()
  for (const row of rows) {
    let stats = byDoctor.get(row.doctorId)
    if (!stats) {
      stats = { doctorId: row.doctorId, counts: emptyStatusCounts(daysInMonth) }
      byDoctor.set(row.doctorId, stats)
    }
    const dayIndex = Number(row.date.slice(8, 10)) - 1
    stats.counts[row.status][dayIndex] += row.count
  }
  return [...byDoctor.values()]
}

export function createDoctorsService(
  repository: DoctorsRepository,
  /** Activity engine (omitted in unit tests). */
  activity?: ActivityLogger,
  /** Settles past pending appointments before counting them (`completePast` of appointments). */
  settle: () => Promise<unknown> = async () => 0,
): DoctorsService {
  const audit = (action: (typeof ActivityActions)[keyof typeof ActivityActions], id: string) =>
    activity?.record({ action, entity: 'doctor', entityId: id })

  return {
    async list(query) {
      const { items, total } = await repository.findPage(query.page, query.limit)
      return toPage(items, total, query)
    },

    async create(input) {
      const doctor = await repository.create({
        name: input.name,
        phone: input.phone ?? null,
        isActive: input.isActive ?? true,
      })
      await audit(ActivityActions.DOCTOR_CREATE, doctor.id)
      return doctor
    },

    async update(id, input) {
      const updated = await repository.update(id, input)
      if (!updated) throw doctorNotFound()
      await audit(ActivityActions.DOCTOR_UPDATE, id)
      return updated
    },

    async remove(id) {
      const result = await repository.delete(id)
      if (result === 'not-found') throw doctorNotFound()
      if (result === 'in-use') {
        throw conflict(
          'This doctor has appointments or treatments and cannot be deleted. Deactivate them instead.',
          'DOCTOR_IN_USE',
        )
      }
      await audit(ActivityActions.DOCTOR_DELETE, id)
    },

    async monthStats({ month }) {
      const { from, to, daysInMonth } = monthRange(month)
      await settle()
      const rows = await repository.countAppointments(from, to)
      return { month, daysInMonth, data: buildMonthStats(rows, daysInMonth) }
    },
  }
}
