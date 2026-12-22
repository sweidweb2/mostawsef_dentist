import type { Page } from './page.js'

/** One entry of the clinic's price list. `price` is the default amount for a new work. */
export type WorkCategory = {
  id: string
  name: string
  /** Decimal(12,2) as a number — two decimals at most. */
  price: number
  createdAt: string
  updatedAt: string
}

/** Fields written by create/update. */
export type WorkCategoryInput = { name: string; price: number }

export type WorkCategoriesPage = Page<WorkCategory>
