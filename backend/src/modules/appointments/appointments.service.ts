import { VISIT_STATUSES } from '../../../../shared/src/visits.js'
import { conflict, notFound, validationError } from '../../errors/app-error.js'
import { ActivityActions, type ActivityLogger } from '../activity-logs/index.js'
import type { AppointmentsRepository, WriteRefusal } from './appointments.repository.js'
import type {
  CreateAppointmentBody,
  ListAppointmentsQuery,
  UpdateAppointmentBody,
} from './appointments.schema.js'
import {
  allowedStatuses,
  type AppointmentStatus,
  hasStarted,
  localClock,
  mergeSlot,
  resolveStatus,
} from './appointments.status.js'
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

const isVisitStatus = (status: AppointmentStatus) =>
  (VISIT_STATUSES as readonly AppointmentStatus[]).includes(status)

const isRefusal = (result: unknown): result is WriteRefusal =>
  result === 'patient-busy' ||
  result === 'doctor-busy' ||
  result === 'doctor-inactive' ||
  result === 'patient-inactive'

const INACTIVE_DOCTOR = 'This doctor is inactive'
const INACTIVE_PATIENT = 'This patient is inactive'
const INACTIVE_DOCTOR_MOVE =
  'This doctor is inactive: their appointments cannot be moved to a later time'
const INACTIVE_PATIENT_MOVE =
  'This patient is inactive: their appointments cannot be moved to a later time'

const appointmentNotFound = () => notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND')

export function createAppointmentsService(
  repository: AppointmentsRepository,
  /** Injectable clock (tests). */
  clock: () => Date = () => new Date(),
  /** Activity engine (omitted in unit tests). Ids and statuses only, never patient data. */
  activity?: ActivityLogger,
  /**
   * Settles past pending visits before a list is read. Defaults to this service's own
   * `completePast`; the module passes the shared one, so parallel reads send one UPDATE.
   */
  settle?: () => Promise<number>,
): AppointmentsService {
  /**
   * The patient and doctor exist, and a newly chosen patient / doctor is active. An appointment
   * that keeps its (since deactivated) patient or doctor can still be edited — `current` holds
   * them. Answers the sent doctor's state (null when no doctor was sent), so callers don't read
   * it again. Both are checked again under their row locks when written (`activeDoctor` /
   * `activePatient`), so a deactivation at the same moment can't slip in between.
   */
  async function assertRefs(
    input: { patientId?: string; doctorId?: string },
    current?: { patientId: string; doctorId: string },
  ) {
    const [patient, doctor] = await Promise.all([
      input.patientId ? repository.patientState(input.patientId) : null,
      input.doctorId ? repository.doctorState(input.doctorId) : null,
    ])
    if (patient === 'missing') throw validationError('Patient not found', { field: 'patientId' })
    if (patient === 'inactive' && input.patientId !== current?.patientId) {
      throw validationError(INACTIVE_PATIENT, { field: 'patientId' })
    }
    if (doctor === 'missing') throw validationError('Doctor not found', { field: 'doctorId' })
    if (doctor === 'inactive' && input.doctorId !== current?.doctorId) {
      throw validationError(INACTIVE_DOCTOR, { field: 'doctorId' })
    }
    return doctor
  }

  function finalStatus(args: Parameters<typeof resolveStatus>[0]) {
    const status = resolveStatus(args)
    if (!status) {
      const allowed = allowedStatuses(args.slot, args.now).join(', ')
      throw validationError(`Status must be one of ${allowed} for this time`, { field: 'status' })
    }
    return status
  }

  /**
   * No double booking: a patient can't be in two appointments at once, nor a doctor. And the
   * doctor is still active when written (a deactivation may have run since `assertRefs`). The
   * repository checks both in the same transaction as the write (`checkSlot`, `activeDoctor`).
   */
  function assertWritable<T>(
    result: T | WriteRefusal,
    inactiveMessage: string,
    inactivePatientMessage = INACTIVE_PATIENT,
  ): T {
    if (!isRefusal(result)) return result
    if (result === 'doctor-inactive') throw validationError(inactiveMessage, { field: 'doctorId' })
    if (result === 'patient-inactive') {
      throw validationError(inactivePatientMessage, { field: 'patientId' })
    }
    if (result === 'patient-busy') {
      throw conflict(
        'This patient already has an appointment at this time',
        'APPOINTMENT_PATIENT_BUSY',
      )
    }
    throw conflict('This doctor already has an appointment at this time', 'APPOINTMENT_DOCTOR_BUSY')
  }

  function completePast() {
    return repository.completePastPending(localClock(clock()))
  }

  return {
    completePast,

    async list(query) {
      // Settle pending visits whose time has passed before reading (the scheduled sweep in
      // jobs/appointment-sweep.ts keeps the table current between reads).
      await (settle ?? completePast)()
      return repository.findInRange(query.from, query.to, query.doctorId)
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
      // Only a slot-holding appointment (pending / completed) is checked for overlaps.
      // A chosen patient is checked active again under their row lock (a new one is active).
      const guard = {
        checkSlot: isVisitStatus(status),
        activeDoctor: true,
        activePatient: !input.newPatient,
      }
      // New patient from the form: created first, in the same write as the appointment.
      const created = assertWritable(
        input.newPatient
          ? await repository.createWithNewPatient(input.newPatient, write, guard)
          : await repository.create({ ...write, patientId: input.patientId! }, guard),
        INACTIVE_DOCTOR,
      )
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
      const before = await repository.findById(id)
      if (!before) throw appointmentNotFound()
      const sentDoctor = await assertRefs(input, before)
      // An inactive doctor keeps the appointments that have started (to record what was done),
      // but none can be moved to a time that hasn't started yet.
      const movesSlot =
        input.date !== undefined || input.startTime !== undefined || input.endTime !== undefined
      const inactiveDoctor =
        movesSlot && (sentDoctor ?? (await repository.doctorState(before.doctorId))) === 'inactive'

      // Decided from the row as it is under the lock (not from `before`), so a parallel edit of
      // the same appointment is built on instead of silently overwritten.
      let changesPeople = false
      let changesDoctor = false
      let changesPatient = false
      let reopens = false
      const outcome = await repository.update(
        id,
        (current) => {
          changesPeople =
            (input.patientId !== undefined && input.patientId !== current.patientId) ||
            (input.doctorId !== undefined && input.doctorId !== current.doctorId)

          const { slot, slotChanged } = mergeSlot(current, input)
          if (slot.endTime <= slot.startTime) {
            throw validationError('End time must be after start time', { field: 'endTime' })
          }
          if (inactiveDoctor && slotChanged && !hasStarted(slot, clock())) {
            throw validationError(INACTIVE_DOCTOR_MOVE, { field: 'doctorId' })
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
          // Only what moved is checked, so an old overlap doesn't block editing the notes.
          const checkSlot =
            isVisitStatus(next.status) &&
            (slotChanged || changesPeople || next.status !== current.status)
          // Linked works belong to the patient and the doctor, and say the visit took place: moving
          // the appointment to someone else, or closing it as cancelled / missed, would contradict
          // them. Checked under the row lock, so a parallel link can't slip in between.
          const closes = next.status !== current.status && !isVisitStatus(next.status)
          // A newly chosen doctor, or a move to a time not started yet, needs an active doctor —
          // checked again under the doctor's lock, in case they were deactivated meanwhile.
          changesDoctor = next.doctorId !== current.doctorId
          const movesToLater = slotChanged && !hasStarted(slot, clock())
          const activeDoctor = changesDoctor || movesToLater
          // Likewise for the patient: an inactive one keeps what took place, but gets nothing
          // upcoming (deactivating them is refused while they have upcoming appointments).
          changesPatient = next.patientId !== current.patientId
          // A cancelled / missed appointment that hasn't started, made pending again, is upcoming
          // again too (an inactive patient's cancelled ones are kept: only pending ones block
          // their deactivation).
          reopens =
            next.status !== current.status &&
            isVisitStatus(next.status) &&
            !isVisitStatus(current.status) &&
            !hasStarted(slot, clock())
          const activePatient = changesPatient || movesToLater || reopens
          return {
            write: next,
            guard: { noVisits: changesPeople || closes, checkSlot, activeDoctor, activePatient },
          }
        },
        // Locked before the appointment, like a deactivation does (no deadlock between them).
        [before.doctorId, ...(input.doctorId ? [input.doctorId] : [])],
      )
      if (!outcome) throw appointmentNotFound()
      const { current } = outcome
      const updated = assertWritable(
        outcome.result,
        changesDoctor ? INACTIVE_DOCTOR : INACTIVE_DOCTOR_MOVE,
        changesPatient || reopens ? INACTIVE_PATIENT : INACTIVE_PATIENT_MOVE,
      )
      if (updated === 'has-visits') {
        throw changesPeople
          ? conflict(
              'This appointment has works. Remove them before changing the patient or the doctor.',
              'APPOINTMENT_HAS_VISITS',
            )
          : conflict(
              'This appointment has works, so it took place. Remove them before marking it cancelled or missed.',
              'APPOINTMENT_HAS_VISITS',
            )
      }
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
      const result = await repository.delete(id)
      if (result === 'not-found') throw appointmentNotFound()
      if (result === 'has-visits') {
        throw conflict(
          'This appointment has works. Remove them before deleting it.',
          'APPOINTMENT_HAS_VISITS',
        )
      }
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
