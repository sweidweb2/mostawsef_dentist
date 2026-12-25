import { hasPrismaCode, pageArgs, prisma, PrismaErrorCodes } from '../../database/index.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type { WorkCategory, WorkCategoryWrite } from './work-categories.types.js'

const select = {
  id: true,
  name: true,
  price: true,
  isActive: true,
  toothSelection: true,
  quantityMode: true,
  chartColor: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.WorkCategorySelect

type Row = Prisma.WorkCategoryGetPayload<{ select: typeof select }>

const toWorkCategory = (row: Row): WorkCategory => ({
  id: row.id,
  name: row.name,
  price: row.price.toNumber(),
  isActive: row.isActive,
  toothSelection: row.toothSelection,
  quantityMode: row.quantityMode,
  chartColor: row.chartColor,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
})

/** `'name-taken'` when another category already has the name (unique column). */
type WriteResult = WorkCategory | 'name-taken'

export type WorkCategoriesRepository = {
  findPage: (page: number, limit: number) => Promise<{ items: WorkCategory[]; total: number }>
  findById: (id: string) => Promise<WorkCategory | null>
  create: (input: WorkCategoryWrite) => Promise<WriteResult>
  /** null when the row no longer exists. */
  update: (id: string, input: Partial<WorkCategoryWrite>) => Promise<WriteResult | null>
  /** `'not-found'` when missing, `'in-use'` when works still reference it. */
  delete: (id: string) => Promise<'deleted' | 'not-found' | 'in-use'>
}

export function createWorkCategoriesRepository(): WorkCategoriesRepository {
  return {
    async findPage(page, limit) {
      const [rows, total] = await Promise.all([
        prisma.workCategory.findMany({
          select,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          ...pageArgs({ page, limit }),
        }),
        prisma.workCategory.count(),
      ])
      return { items: rows.map(toWorkCategory), total }
    },
    async findById(id) {
      const row = await prisma.workCategory.findUnique({ where: { id }, select })
      return row ? toWorkCategory(row) : null
    },
    async create(input) {
      try {
        return toWorkCategory(await prisma.workCategory.create({ data: input, select }))
      } catch (error) {
        if (hasPrismaCode(error, PrismaErrorCodes.UNIQUE)) return 'name-taken'
        throw error
      }
    },
    async update(id, input) {
      try {
        return toWorkCategory(
          await prisma.workCategory.update({ where: { id }, data: input, select }),
        )
      } catch (error) {
        if (hasPrismaCode(error, PrismaErrorCodes.NOT_FOUND)) return null
        if (hasPrismaCode(error, PrismaErrorCodes.UNIQUE)) return 'name-taken'
        throw error
      }
    },
    async delete(id) {
      if ((await prisma.workItem.count({ where: { workCategoryId: id } })) > 0) return 'in-use'
      try {
        const { count } = await prisma.workCategory.deleteMany({ where: { id } })
        return count > 0 ? 'deleted' : 'not-found'
      } catch (error) {
        // A work referencing the category was added between the check and the delete.
        if (hasPrismaCode(error, PrismaErrorCodes.FOREIGN_KEY)) return 'in-use'
        throw error
      }
    },
  }
}
