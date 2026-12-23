import { conflict, notFound, validationError } from '../../errors/app-error.js'
import { ActivityActions, type ActivityLogger } from '../activity-logs/index.js'
import type { AppointmentsRepository } from './appointments.repository.js'
import type {
  CreateAppointmentBody,
  ListAppointmentsQuery,
  UpdateAppointmentBody,
} from './appointments.schema.js'
import { allowedStatuses, localClock, mergeSlot, resolveStatus } from './appointments.status.js'
import type {
  Appointment,
  AppointmentWrite,
  DoctorOption,
  PatientOption,
} from './appointments.types.js'

export type AppointmentsService = {
  list: (query: ListAppointmentsQuery) => Promise<Appointment[]>
  /** "Past = completed": PENDING visits whose end has passed → COMPLETED. Returns the count. */
  completePast: () => Promise<number>
  create: (input: CreateAppointmentBody) => Promise<Appointment>
  update: (id: string, input: UpdateAppointmentBody) => Promise<Appointment>
  remove: (id: string) => Promise<void>
  patientOptions: (search: string) => Promise<PatientOption[]>
  doctorOptions: () => Promise<DoctorOption[]>
}

const PATIENT_OPTIONS_LIMIT = 20

const appointmentNotFound = () => notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND')

export function createAppointmentsService(
  repository: AppointmentsRepository,
  /** Injectable clock (tests). */
  clock: () => Date = () => new Date(),
  /** Activity engine (omitted in unit tests). Ids and statuses only, never patient data. */
  activity?: ActivityLogger,
): AppointmentsService {
  async function assertRefs(input: { patientId?: string; doctorId?: string }) {
    const [patientOk, doctorOk] = await Promise.all([
      input.patientId ? repository.patientExists(input.patientId) : true,
      input.doctorId ? repository.doctorExists(input.doctorId) : true,
    ])
    if (!patientOk) throw validationError('Patient not found', { field: 'patientId' })
    if (!doctorOk) throw validationError('Doctor not found', { field: 'doctorId' })
  }

  function finalStatus(args: Parameters<typeof resolveStatus>[0]) {
    const status = resolveStatus(args)
    if (!status) {
      const allowed = allowedStatuses(args.slot, args.now).join(', ')
      throw validationError(`Status must be one of ${allowed} for this time`, { field: 'status' })
    }
    return status
  }

  function completePast() {
    return repository.completePastPending(localClock(clock()))
  }

  return {
    completePast,

    async list(query) {
      // Settle pending visits whose time has passed before reading (the scheduled sweep in
      // jobs/appointment-sweep.ts keeps the table current between reads).
      await completePast()
      return repository.findInRange(query.from, query.to)
    },

    async create(input) {
      await assertRefs({ patientId: input.patientId, doctorId: input.doctorId })
      const slot = { date: input.date, startTime: input.startTime, endTime: input.endTime }
      const status = finalStatus({
        slot,
        previous: null,
        requested: input.status,
        slotChanged: true,
        now: clock(),
      })
      const write = { ...slot, doctorId: input.doctorId, notes: input.notes ?? null, status }
      // New patient from the form: created first, in the same write as the appointment.
      const created = input.newPatient
        ? await repository.createWithNewPatient(input.newPatient, write)
        : await repository.create({ ...write, patientId: input.patientId! })
      if (created === 'file-number-taken') {
        throw conflict(
          'A patient with this file number already exists',
          'PATIENT_FILE_NUMBER_TAKEN',
        )
      }
      await activity?.record({
        action: ActivityActions.APPOINTMENT_CREATE,
        entity: 'appointment',
        entityId: created.id,
        meta: {
          patientId: created.patientId,
          doctorId: created.doctorId,
          status: created.status,
          newPatient: Boolean(input.newPatient),
        },
      })
      if (input.newPatient) {
        await activity?.record({
          action: ActivityActions.PATIENT_CREATE,
          entity: 'patient',
          entityId: created.patientId,
          meta: { appointmentId: created.id },
        })
      }
      return created
    },

    async update(id, input) {
      const current = await repository.findById(id)
      if (!current) throw appointmentNotFound()
      await assertRefs(input)
      // Linked works belong to the patient and the doctor: moving the appointment to someone
      // else would attach those treatments to the wrong person.
      const changesPeople =
        (input.patientId !== undefined && input.patientId !== current.patientId) ||
        (input.doctorId !== undefined && input.doctorId !== current.doctorId)
      if (changesPeople && (await repository.countVisits(id)) > 0) {
        throw conflict(
          'This appointment has works. Remove them before changing the patient or the doctor.',
          'APPOINTMENT_HAS_VISITS',
        )
      }

      const { slot, slotChanged } = mergeSlot(current, input)
      if (slot.endTime <= slot.startTime) {
        throw validationError('End time must be after start time', { field: 'endTime' })
      }

      const next: AppointmentWrite = {
        ...slot,
        patientId: input.patientId ?? current.patientId,
        doctorId: input.doctorId ?? current.doctorId,
        notes: input.notes === undefined ? current.notes : input.notes,
        status: finalStatus({
          slot,
          previous: current.status,
          requested: input.status,
          slotChanged,
          now: clock(),
        }),
      }
      const updated = await repository.update(id, next)
      if (!updated) throw appointmentNotFound()
      await activity?.record({
        action: ActivityActions.APPOINTMENT_UPDATE,
        entity: 'appointment',
        entityId: id,
        meta: {
          fields: Object.keys(input),
          ...(updated.status !== current.status
            ? { status: [current.status, updated.status] }
            : {}),
        },
      })
      return updated
    },

    async remove(id) {
      if (!(await repository.delete(id))) throw appointmentNotFound()
      await activity?.record({
        action: ActivityActions.APPOINTMENT_DELETE,
        entity: 'appointment',
        entityId: id,
      })
    },

    patientOptions: (search) => repository.searchPatients(search, PATIENT_OPTIONS_LIMIT),
    doctorOptions: () => repository.listDoctors(),
  }
}
