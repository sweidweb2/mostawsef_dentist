import { hasPrismaCode, prisma, PrismaErrorCodes } from '../../database/index.js'
import {
  createWorkTx,
  lockWork,
  type StoredItem,
  toWork,
  type Tx,
  workInclude,
  writePaymentTx,
} from '../works/index.js'
import type {
  AppointmentStatus,
  ItemTeethRefusal,
  PaymentChange,
  PaymentRefusal,
  ToothSettings,
  VisitPaymentInput,
  VisitRefusal,
  Work,
  WorkItemInput,
} from './visits.types.js'

/** What one save does: link an existing work or create one, plus an optional payment. */
export type VisitPlan =
  | { kind: 'existing'; workId: string; payment: VisitPaymentInput | null }
  | {
      kind: 'new'
      work: { items: WorkItemInput[] }
      payment: VisitPaymentInput | null
    }

export type LinkResult =
  | { status: 'ok'; work: Work; createdWork: boolean; paymentId: string | null }
  | { status: 'appointment-not-found' }
  | { status: 'refused'; reason: VisitRefusal }
  | { status: 'work-not-found' }
  | { status: 'work-other-patient' }
  | { status: 'work-other-doctor' }
  | { status: 'already-linked' }
  | { status: 'category-not-found' }
  | { status: 'category-inactive' }
  | { status: 'teeth-refused'; reason: ItemTeethRefusal }
  | { status: 'payment-refused'; reason: PaymentRefusal }

/** The business rules the repository applies inside the transaction (from the service). */
export type LinkRules = {
  visit: (appointment: { status: AppointmentStatus; visitCount: number }) => VisitRefusal | null
  payment: (change: PaymentChange) => PaymentRefusal | null
  /** The new work's items as they will be stored (teeth checked), or why they are refused. */
  items: (
    items: readonly WorkItemInput[],
    settings: Record<string, ToothSettings>,
  ) => StoredItem[] | ItemTeethRefusal
}

export type VisitsRepository = {
  /** The appointment's works, oldest first; null when the appointment doesn't exist. */
  listWorks: (appointmentId: string) => Promise<Work[] | null>
  /**
   * One transaction: the new work (if any), its payment (if any) and the link — all or nothing.
   * A new work gets the appointment's patient and doctor; a linked one must already have them.
   * The appointment's row (and a linked work's row) stays locked meanwhile, so a parallel
   * patient/doctor change or link waits.
   */
  link: (appointmentId: string, plan: VisitPlan, rules: LinkRules) => Promise<LinkResult>
  /** false when the link doesn't exist. */
  unlink: (appointmentId: string, workId: string) => Promise<boolean>
}

/** Thrown inside the transaction to roll back what it already wrote; caught right outside. */
class Rollback {
  constructor(readonly result: LinkResult) {}
}

async function lockAppointment(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<
    { patientId: string; doctorId: string; status: AppointmentStatus }[]
  >`
    SELECT "patientId", "doctorId", "status"::text AS "status"
    FROM "appointments" WHERE "id" = ${id} FOR UPDATE`
  return rows[0] ?? null
}

async function linkTx(
  tx: Tx,
  appointmentId: string,
  plan: VisitPlan,
  rules: LinkRules,
): Promise<LinkResult> {
  const appointment = await lockAppointment(tx, appointmentId)
  if (!appointment) return { status: 'appointment-not-found' }
  const visitCount = await tx.visit.count({ where: { appointmentId } })
  const refusal = rules.visit({ status: appointment.status, visitCount })
  if (refusal) return { status: 'refused', reason: refusal }

  let work: Work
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
    work = toWork(row)
  } else {
    const categoryIds = [...new Set(plan.work.items.map((item) => item.workCategoryId))]
    const categories = await tx.workCategory.findMany({
      where: { id: { in: categoryIds } },
      select: { id: true, isActive: true, toothSelection: true, quantityMode: true },
    })
    if (categories.length < categoryIds.length) return { status: 'category-not-found' }
    if (categories.some((c) => !c.isActive)) return { status: 'category-inactive' }
    const items = rules.items(plan.work.items, Object.fromEntries(categories.map((c) => [c.id, c])))
    if (typeof items === 'string') return { status: 'teeth-refused', reason: items }
    work = await createWorkTx(tx, {
      items,
      patientId: appointment.patientId,
      doctorId: appointment.doctorId,
    })
  }

  let paymentId: string | null = null
  if (plan.payment) {
    const written = await writePaymentTx(
      tx,
      work.id,
      { kind: 'create', input: { ...plan.payment, type: 'PAYMENT' } },
      rules.payment,
    )
    // A refused payment must not leave the new work behind.
    if (written.status === 'refused') {
      throw new Rollback({ status: 'payment-refused', reason: written.reason })
    }
    if (written.status !== 'ok') throw new Rollback({ status: 'work-not-found' })
    work = written.work
    paymentId = written.payment?.id ?? null
  }

  await tx.visit.create({ data: { appointmentId, workId: work.id } })
  return { status: 'ok', work, createdWork: plan.kind === 'new', paymentId }
}

export function createVisitsRepository(): VisitsRepository {
  return {
    async listWorks(appointmentId) {
      const [exists, rows] = await Promise.all([
        prisma.appointment.count({ where: { id: appointmentId } }),
        prisma.work.findMany({
          where: { visits: { some: { appointmentId } } },
          include: workInclude,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          // Bounded by MAX_VISITS_PER_APPOINTMENT (checked on every link).
        }),
      ])
      return exists > 0 ? rows.map(toWork) : null
    },

    async link(appointmentId, plan, rules) {
      try {
        return await prisma.$transaction((tx) => linkTx(tx, appointmentId, plan, rules))
      } catch (error) {
        if (error instanceof Rollback) return error.result
        // The same link saved in parallel (the appointment lock makes this very unlikely).
        if (hasPrismaCode(error, PrismaErrorCodes.UNIQUE)) return { status: 'already-linked' }
        throw error
      }
    },

    async unlink(appointmentId, workId) {
      const { count } = await prisma.visit.deleteMany({ where: { appointmentId, workId } })
      return count > 0
    },
  }
}
