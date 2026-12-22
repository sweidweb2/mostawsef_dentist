import { z } from 'zod'

import { paginationQuerySchema } from '../_shared/pagination.schema.js'

/** Largest value a `Decimal(12, 2)` column holds. */
export const MAX_PRICE = 9_999_999_999.99

const idSchema = z.string().trim().min(1).max(64)
const nameSchema = z.string().trim().min(1, { message: 'Name is required' }).max(200)
const priceSchema = z
  .number({ message: 'Price must be a number' })
  .finite()
  .min(0, { message: 'Price cannot be negative' })
  .max(MAX_PRICE, { message: 'Price is too large' })
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, {
    message: 'Price can have at most 2 decimals',
  })

export const workCategoryIdParamsSchema = z.object({ id: idSchema })

export const listWorkCategoriesQuerySchema = paginationQuerySchema

export const createWorkCategoryBodySchema = z.object({ name: nameSchema, price: priceSchema })

export const updateWorkCategoryBodySchema = z
  .object({ name: nameSchema.optional(), price: priceSchema.optional() })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })

export type ListWorkCategoriesQuery = z.infer<typeof listWorkCategoriesQuerySchema>
export type CreateWorkCategoryBody = z.infer<typeof createWorkCategoryBodySchema>
export type UpdateWorkCategoryBody = z.infer<typeof updateWorkCategoryBodySchema>
