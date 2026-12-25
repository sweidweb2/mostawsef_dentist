import { describe, expect, it, vi } from 'vitest'

import { AppError } from '../../src/errors/app-error.js'
import type { WorkCategoriesRepository } from '../../src/modules/work-categories/work-categories.repository.js'
import {
  createWorkCategoryBodySchema,
  updateWorkCategoryBodySchema,
} from '../../src/modules/work-categories/work-categories.schema.js'
import { createWorkCategoriesService } from '../../src/modules/work-categories/work-categories.service.js'

function fakeRepository(
  overrides: Partial<WorkCategoriesRepository> = {},
): WorkCategoriesRepository {
  return {
    findPage: async () => ({ items: [], total: 0 }),
    findById: async () => null,
    create: async (input) => ({
      id: 'w1',
      ...input,
      isActive: input.isActive ?? true,
      toothSelection: input.toothSelection ?? 'NONE',
      quantityMode: input.quantityMode ?? 'MANUAL',
      chartColor: input.chartColor ?? null,
      createdAt: 'x',
      updatedAt: 'x',
    }),
    update: async () => null,
    delete: async () => 'deleted',
    ...overrides,
  }
}

const failureOf = async (promise: Promise<unknown>) => {
  try {
    await promise
    return null
  } catch (error) {
    return error instanceof AppError ? [error.status, error.code] : error
  }
}

describe('work category schemas', () => {
  it('trims the name and accepts a price with up to 2 decimals', () => {
    expect(createWorkCategoryBodySchema.parse({ name: '  Filling ', price: 30.5 })).toEqual({
      name: 'Filling',
      price: 30.5,
    })
    expect(createWorkCategoryBodySchema.safeParse({ name: 'X', price: 0.29 }).success).toBe(true)
  })

  it('rejects a blank name, a negative price and more than 2 decimals', () => {
    expect(createWorkCategoryBodySchema.safeParse({ name: ' ', price: 1 }).success).toBe(false)
    expect(createWorkCategoryBodySchema.safeParse({ name: 'X', price: -1 }).success).toBe(false)
    expect(createWorkCategoryBodySchema.safeParse({ name: 'X', price: 1.234 }).success).toBe(false)
    expect(createWorkCategoryBodySchema.safeParse({ name: 'X', price: '10' }).success).toBe(false)
  })

  it('needs at least one field to update', () => {
    expect(updateWorkCategoryBodySchema.safeParse({}).success).toBe(false)
    expect(updateWorkCategoryBodySchema.safeParse({ price: 40 }).success).toBe(true)
  })
})

describe('work categories service', () => {
  it('wraps the page with its meta', async () => {
    const service = createWorkCategoriesService(
      fakeRepository({ findPage: async () => ({ items: [], total: 33 }) }),
    )
    await expect(service.list({ page: 1, limit: 100 })).resolves.toEqual({
      data: [],
      meta: { page: 1, limit: 100, total: 33 },
    })
  })

  it('creates and records the activity', async () => {
    const record = vi.fn(async () => {})
    const service = createWorkCategoriesService(fakeRepository(), { record })

    await expect(service.create({ name: 'Filling', price: 30 })).resolves.toMatchObject({
      id: 'w1',
      price: 30,
    })
    expect(record).toHaveBeenCalledWith({
      action: 'work-category.create',
      entity: 'work-category',
      entityId: 'w1',
    })
  })

  it('refuses a duplicate name with 409', async () => {
    const service = createWorkCategoriesService(
      fakeRepository({ create: async () => 'name-taken', update: async () => 'name-taken' }),
    )
    expect(await failureOf(service.create({ name: 'Filling', price: 30 }))).toEqual([
      409,
      'WORK_CATEGORY_NAME_TAKEN',
    ])
    expect(await failureOf(service.update('w1', { name: 'Filling' }))).toEqual([
      409,
      'WORK_CATEGORY_NAME_TAKEN',
    ])
  })

  it('reports a missing category as 404', async () => {
    const service = createWorkCategoriesService(fakeRepository({ delete: async () => 'not-found' }))
    expect(await failureOf(service.update('nope', { price: 1 }))).toEqual([
      404,
      'WORK_CATEGORY_NOT_FOUND',
    ])
    expect(await failureOf(service.remove('nope'))).toEqual([404, 'WORK_CATEGORY_NOT_FOUND'])
  })

  it('keeps a category that treatments use, and records nothing', async () => {
    const record = vi.fn(async () => {})
    const service = createWorkCategoriesService(fakeRepository({ delete: async () => 'in-use' }), {
      record,
    })
    expect(await failureOf(service.remove('w1'))).toEqual([409, 'WORK_CATEGORY_IN_USE'])
    expect(record).not.toHaveBeenCalled()
  })
})
