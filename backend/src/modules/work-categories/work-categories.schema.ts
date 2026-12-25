import { z } from 'zod'

import {
  CHART_COLOR_PATTERN,
  QUANTITY_MODES,
  TOOTH_SELECTIONS,
} from '../../../../shared/src/teeth.js'
import { atLeastOneField, idParamsSchema } from '../_shared/fields.schema.js'
import { moneyField } from '../_shared/money.schema.js'
import { paginationQuerySchema } from '../_shared/pagination.schema.js'

const nameSchema = z.string().trim().min(1, { message: 'Name is required' }).max(200)
const priceSchema = moneyField('Price')
const toothSelectionSchema = z.enum(TOOTH_SELECTIONS)
const quantityModeSchema = z.enum(QUANTITY_MODES)
/** `#rrggbb`; null or blank = the app's default colour. */
const chartColorSchema = z
  .string()
  .trim()
  .nullable()
  .transform((v) => v || null)
  .refine((v) => v === null || CHART_COLOR_PATTERN.test(v), {
    message: 'Colour must look like #1a2b3c',
  })

/** PER_TOOTH counts teeth, so only a category whose items always have teeth can use it. */
const perToothNeedsRequired = (v: { toothSelection?: string; quantityMode?: string }) =>
  v.quantityMode !== 'PER_TOOTH' || v.toothSelection === 'REQUIRED'

export const workCategoryIdParamsSchema = idParamsSchema

export const listWorkCategoriesQuerySchema = paginationQuerySchema

export const createWorkCategoryBodySchema = z
  .object({
    name: nameSchema,
    price: priceSchema,
    isActive: z.boolean().optional(),
    /** NONE / MANUAL when absent. */
    toothSelection: toothSelectionSchema.optional(),
    quantityMode: quantityModeSchema.optional(),
    chartColor: chartColorSchema.optional(),
  })
  .refine(perToothNeedsRequired, {
    message: 'Per-tooth quantity needs teeth to be required',
    path: ['quantityMode'],
  })

export const updateWorkCategoryBodySchema = z
  .object({
    name: nameSchema.optional(),
    price: priceSchema.optional(),
    isActive: z.boolean().optional(),
    toothSelection: toothSelectionSchema.optional(),
    quantityMode: quantityModeSchema.optional(),
    chartColor: chartColorSchema.optional(),
  })
  .refine(...atLeastOneField)

export type ListWorkCategoriesQuery = z.infer<typeof listWorkCategoriesQuerySchema>
export type CreateWorkCategoryBody = z.infer<typeof createWorkCategoryBodySchema>
export type UpdateWorkCategoryBody = z.infer<typeof updateWorkCategoryBodySchema>
