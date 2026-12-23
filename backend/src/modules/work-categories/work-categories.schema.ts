import { z } from 'zod'

import { atLeastOneField, idParamsSchema } from '../_shared/fields.schema.js'
import { moneyField } from '../_shared/money.schema.js'
import { paginationQuerySchema } from '../_shared/pagination.schema.js'

const nameSchema = z.string().trim().min(1, { message: 'Name is required' }).max(200)
const priceSchema = moneyField('Price')

export const workCategoryIdParamsSchema = idParamsSchema

export const listWorkCategoriesQuerySchema = paginationQuerySchema

export const createWorkCategoryBodySchema = z.object({
  name: nameSchema,
  price: priceSchema,
  isActive: z.boolean().optional(),
})

export const updateWorkCategoryBodySchema = z
  .object({
    name: nameSchema.optional(),
    price: priceSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine(...atLeastOneField)

export type ListWorkCategoriesQuery = z.infer<typeof listWorkCategoriesQuerySchema>
export type CreateWorkCategoryBody = z.infer<typeof createWorkCategoryBodySchema>
export type UpdateWorkCategoryBody = z.infer<typeof updateWorkCategoryBodySchema>
