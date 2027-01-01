import { toPage } from '../../../../shared/src/page.js'
import { conflict, notFound } from '../../errors/app-error.js'
import { ActivityActions, type ActivityLogger, recordAll } from '../activity-logs/index.js'
import type { DoctorsRepository } from './doctors.repository.js'
import type {
  CreateDoctorBody,
  DoctorStatsQuery,
  ListDoctorsQuery,
  UpdateDoctorBody,
} from './doctors.schema.js'
import { buildMonthStats, buildWorkStats, monthRange } from './doctors.stats.js'
import {
  type Doctor,
  type DoctorsMonthStats,
  type DoctorsPage,
  type DoctorWorkStats,
  localClock,
} from './doctors.types.js'

export type DoctorsService = {
  list: (query: ListDoctorsQuery) => Promise<DoctorsPage>
  create: (input: CreateDoctorBody) => Promise<Doctor>
  update: (id: string, input: UpdateDoctorBody) => Promise<Doctor>
  remove: (id: string) => Promise<void>
  /** How many appointments of the doctor haven't started yet (deactivating deletes them). */
  upcoming: (id: string) => Promise<{ count: number }>
  monthStats: (query: DoctorStatsQuery) => Promise<DoctorsMonthStats>
  /** The doctor's work items of the month per category (by the day each item was done). */
  workStats: (id: string, query: DoctorStatsQuery) => Promise<DoctorWorkStats>
}

const doctorNotFound = () => notFound('Doctor not found', 'DOCTOR_NOT_FOUND')

export function createDoctorsService(
  repository: DoctorsRepository,
  /** Activity engine (omitted in unit tests). */
  activity?: ActivityLogger,
  /** Settles past pending appointments before counting them (`completePast` of appointments). */
  settle: () => Promise<unknown> = async () => 0,
  /** Injectable clock (tests): "upcoming" = not started at this local time. */
  clock: () => Date = () => new Date(),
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

    async upcoming(id) {
      const count = await repository.countUpcoming(id, localClock(clock()))
      if (count === null) throw doctorNotFound()
      return { count }
    },

    async update(id, { deleteUpcoming, ...input }) {
      if (input.isActive === false) {
        const result = await repository.deactivate(
          id,
          input,
          localClock(clock()),
          deleteUpcoming === true,
        )
        if (!result) throw doctorNotFound()
        if (result === 'has-upcoming') {
          throw conflict(
            'This doctor has upcoming appointments. Deactivating them deletes those appointments.',
            'DOCTOR_HAS_UPCOMING',
          )
        }
        await recordAll(
          activity,
          result.deleted.map((appointment) => ({
            action: ActivityActions.APPOINTMENT_DELETE,
            entity: 'appointment',
            entityId: appointment.id,
            meta: {
              reason: 'doctor-deactivated',
              doctorId: id,
              unlinkedWorkIds: appointment.workIds,
            },
          })),
        )
        await activity?.record({
          action: ActivityActions.DOCTOR_UPDATE,
          entity: 'doctor',
          entityId: id,
          meta: { isActive: false, deletedAppointments: result.deleted.length },
        })
        return result.doctor
      }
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

    async workStats(id, { month }) {
      const { from, to } = monthRange(month)
      const items = await repository.findWorkItems(id, from, to)
      if (!items) throw doctorNotFound()
      return { doctorId: id, month, data: buildWorkStats(items, from, to) }
    },
  }
}
