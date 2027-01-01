import { conflict, notFound, validationError } from '../../errors/app-error.js'
import { ActivityActions, type ActivityLogger } from '../activity-logs/index.js'
import { resolveItems, TEETH_REFUSALS } from '../works/index.js'
import type { LinkResult, VisitPlan, VisitsRepository } from './visits.repository.js'
import type { CreateVisitBody } from './visits.schema.js'
import {
  type AppointmentWorks,
  MAX_VISITS_PER_APPOINTMENT,
  toDateKey,
  type VisitRefusal,
  visitRefusal,
  type VisitResult,
} from './visits.types.js'

export type VisitsService = {
  list: (appointmentId: string) => Promise<AppointmentWorks>
  create: (appointmentId: string, input: CreateVisitBody) => Promise<VisitResult>
  remove: (appointmentId: string, workId: string) => Promise<void>
}

const appointmentNotFound = () => notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND')

const VISIT_REFUSALS: Record<VisitRefusal, [message: string, code: string]> = {
  'appointment-closed': [
    'Works can only be added to a pending or completed appointment',
    'APPOINTMENT_CLOSED',
  ],
  'too-many': [
    `An appointment can have at most ${MAX_VISITS_PER_APPOINTMENT} works`,
    'VISIT_LIMIT_REACHED',
  ],
}

/** Every way a link can fail → the HTTP error (a successful result passes through). */
function finish(result: LinkResult): Extract<LinkResult, { status: 'ok' }> {
  switch (result.status) {
    case 'ok':
      return result
    case 'appointment-not-found':
      throw appointmentNotFound()
    case 'refused':
      throw conflict(...VISIT_REFUSALS[result.reason])
    case 'work-not-found':
      throw validationError('Work not found', { field: 'workId' })
    case 'work-other-patient':
      throw validationError('This work belongs to another patient', { field: 'workId' })
    case 'work-other-doctor':
      throw validationError("This work is another doctor's", { field: 'workId' })
    case 'already-linked':
      throw conflict('This work is already in this appointment', 'VISIT_EXISTS')
    case 'work-exists':
      throw conflict(
        'This appointment already has its own work. Add the items to it, or create a separate work.',
        'VISIT_WORK_EXISTS',
      )
    case 'category-not-found':
      throw validationError('Work category not found', { field: 'newWork.items' })
    case 'category-inactive':
      throw validationError('This work category is inactive', { field: 'newWork.items' })
    case 'teeth-refused':
      throw validationError(TEETH_REFUSALS[result.reason], { field: 'newWork.items' })
  }
}

export function createVisitsService(
  repository: VisitsRepository,
  /** Activity engine (omitted in unit tests). Ids only, never amounts or patient data. */
  activity?: ActivityLogger,
  /** Clock for "an appointment that hasn't come yet" on an unlink (the clinic's local day). */
  now: () => Date = () => new Date(),
): VisitsService {
  return {
    async list(appointmentId) {
      const works = await repository.listWorks(appointmentId)
      if (!works) throw appointmentNotFound()
      return { appointmentId, works }
    },

    async create(appointmentId, input) {
      const plan: VisitPlan = input.newWork
        ? { kind: 'new', work: input.newWork, separate: input.separate }
        : { kind: 'existing', workId: input.workId! }

      const { work } = finish(
        await repository.link(appointmentId, plan, {
          visit: visitRefusal,
          // A new work: no saved teeth to keep.
          items: (items) => resolveItems(items, null),
        }),
      )

      if (work.createdHere) {
        await activity?.record({
          action: ActivityActions.WORK_CREATE,
          entity: 'work',
          entityId: work.id,
          meta: { appointmentId, separate: plan.kind === 'new' && plan.separate },
        })
      }
      await activity?.record({
        action: ActivityActions.VISIT_CREATE,
        entity: 'appointment',
        entityId: appointmentId,
        meta: { workId: work.id },
      })
      return { work }
    },

    async remove(appointmentId, workId) {
      if (!(await repository.unlink(appointmentId, workId, toDateKey(now())))) {
        throw notFound('This work is not in this appointment', 'VISIT_NOT_FOUND')
      }
      await activity?.record({
        action: ActivityActions.VISIT_DELETE,
        entity: 'appointment',
        entityId: appointmentId,
        meta: { workId },
      })
    },
  }
}
