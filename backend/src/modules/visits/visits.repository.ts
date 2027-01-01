import { hasPrismaCode, prisma, PrismaErrorCodes } from '../../database/index.js'
import { lockAppointment } from '../appointments/index.js'
import {
  createWorkTx,
  lockWork,
  type StoredItem,
  toWork,
  type Tx,
  workInclude,
} from '../works/index.js'
import { moveWorkDaysTx } from '../works/works.days.js'
import type {
  AppointmentStatus,
  AppointmentWork,
  ItemTeethRefusal,
  VisitRefusal,
  WorkItemInput,
} from './visits.types.js'

/** What one save does: link an existing work, or create one in the appointment. */
export type VisitPlan =
  | { kind: 'existing'; workId: string }
  | {
      kind: 'new'
      work: { items: WorkItemInput[] }
      /** A second work created here, on purpose (a separate bill). */
      separate: boolean
    }

export type LinkResult =
  | { status: 'ok'; work: AppointmentWork }
  | { status: 'appointment-not-found' }
  | { status: 'refused'; reason: VisitRefusal }
  | { status: 'work-not-found' }
  | { status: 'work-other-patient' }
  | { status: 'work-other-doctor' }
  | { status: 'already-linked' }
  | { status: 'work-exists' }
  | { status: 'category-not-found' }
  | { status: 'category-inactive' }
  | { status: 'teeth-refused'; reason: ItemTeethRefusal }

/** The business rules the repository applies inside the transaction (from the service). */
export type LinkRules = {
  visit: (appointment: { status: AppointmentStatus; visitCount: number }) => VisitRefusal | null
  /** The new work's items as they will be stored (teeth checked), or why they are refused. */
  items: (items: readonly WorkItemInput[]) => StoredItem[] | ItemTeethRefusal
}

export type VisitsRepository = {
  /** The appointment's works, oldest first; null when the appointment doesn't exist. */
  listWorks: (appointmentId: string) => Promise<AppointmentWork[] | null>
  /**
   * One transaction: the new work (if any) and the link — all or nothing. A new work gets the
   * appointment's patient and doctor, and its items are done on the appointment's date; a linked
   * one must already have them. An appointment creates one work of its own unless `separate`.
   * The appointment's row (and a linked work's row) stays locked meanwhile, so a parallel
   * patient/doctor change or link waits.
   */
  link: (appointmentId: string, plan: VisitPlan, rules: LinkRules) => Promise<LinkResult>
  /**
   * false when the link doesn't exist. Unlinked from an appointment dated after `today`
   * (`YYYY-MM-DD`), what the work says was done there is done today instead: that day hasn't come
   * and the work no longer says it will be done then (see `moveWorkDaysTx`).
   */
  unlink: (appointmentId: string, workId: string, today: string) => Promise<boolean>
}

async function linkTx(
  tx: Tx,
  appointmentId: string,
  plan: VisitPlan,
  rules: LinkRules,
): Promise<LinkResult> {
  const appointment = await lockAppointment(tx, appointmentId)
  if (!appointment) return { status: 'appointment-not-found' }
  const [visitCount, createdHere] = await Promise.all([
    tx.visit.count({ where: { appointmentId } }),
    plan.kind === 'new' ? tx.visit.count({ where: { appointmentId, createdHere: true } }) : 0,
  ])
  const refusal = rules.visit({ status: appointment.status, visitCount })
  if (refusal) return { status: 'refused', reason: refusal }

  if (plan.kind === 'existing') {
    // Locked like a work edit, so a parallel patient/doctor change of the work waits (and then
    // sees this link) instead of moving it away from the appointment's people.
    if (!(await lockWork(tx, plan.workId))) return { status: 'work-not-found' }
    const row = await tx.work.findUnique({ where: { id: plan.workId }, include: workInclude })
    if (!row) return { status: 'work-not-found' }
    if (row.patientId !== appointment.patientId) return { status: 'work-other-patient' }
    if (row.doctorId !== appointment.doctorId) return { status: 'work-other-doctor' }
    const linked = await tx.visit.count({ where: { appointmentId, workId: plan.workId } })
    if (linked > 0) return { status: 'already-linked' }
    await tx.visit.create({ data: { appointmentId, workId: plan.workId } })
    // Read before the link was written: count it.
    const linkedWork = toWork(row)
    return {
      status: 'ok',
      work: {
        ...linkedWork,
        appointmentCount: linkedWork.appointmentCount + 1,
        createdHere: false,
      },
    }
  }

  // The visit's own work exists: more items go on it, unless a separate bill was asked for.
  if (createdHere > 0 && !plan.separate) return { status: 'work-exists' }
  const categoryIds = [...new Set(plan.work.items.map((item) => item.workCategoryId))]
  const categories = await tx.workCategory.findMany({
    where: { id: { in: categoryIds } },
    select: { id: true, isActive: true },
  })
  if (categories.length < categoryIds.length) return { status: 'category-not-found' }
  if (categories.some((c) => !c.isActive)) return { status: 'category-inactive' }
  const items = rules.items(plan.work.items)
  if (typeof items === 'string') return { status: 'teeth-refused', reason: items }
  // Deliberately no "active doctor / patient" check here (unlike `POST /works`): the work records
  // what was done in an appointment that exists. Deactivating a doctor deletes their appointments
  // that haven't started, and none can be moved to a later time, so an inactive doctor's remaining
  // appointments took place and must stay recordable. A patient can't be deactivated while they
  // have upcoming appointments, so the same holds for them.
  const work = await createWorkTx(
    tx,
    { items, patientId: appointment.patientId, doctorId: appointment.doctorId },
    appointment.date,
  )
  await tx.visit.create({ data: { appointmentId, workId: work.id, createdHere: true } })
  return { status: 'ok', work: { ...work, appointmentCount: 1, createdHere: true } }
}

export function createVisitsRepository(): VisitsRepository {
  return {
    async listWorks(appointmentId) {
      const [exists, rows] = await Promise.all([
        prisma.appointment.count({ where: { id: appointmentId } }),
        prisma.visit.findMany({
          where: { appointmentId },
          select: { createdHere: true, work: { include: workInclude } },
          orderBy: [{ work: { createdAt: 'asc' } }, { work: { id: 'asc' } }],
          // Bounded by MAX_VISITS_PER_APPOINTMENT (checked on every link).
        }),
      ])
      return exists > 0
        ? rows.map((row) => ({ ...toWork(row.work), createdHere: row.createdHere }))
        : null
    },

    async link(appointmentId, plan, rules) {
      try {
        return await prisma.$transaction((tx) => linkTx(tx, appointmentId, plan, rules))
      } catch (error) {
        // The same link saved in parallel (the appointment lock makes this very unlikely).
        if (hasPrismaCode(error, PrismaErrorCodes.UNIQUE)) return { status: 'already-linked' }
        throw error
      }
    },

    async unlink(appointmentId, workId, today) {
      return prisma.$transaction(async (tx) => {
        // Locked like any link, so a parallel move of the appointment waits.
        const appointment = await lockAppointment(tx, appointmentId)
        if (!appointment) return false
        if (appointment.date > today) {
          await moveWorkDaysTx(tx, appointmentId, appointment.date, today, { workId })
        }
        const { count } = await tx.visit.deleteMany({ where: { appointmentId, workId } })
        return count > 0
      })
    },
  }
}
