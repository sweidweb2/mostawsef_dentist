import type { Page } from './page.js'
import type { QuantityMode, ToothSelection } from './teeth.js'

/** One entry of the clinic's price list. `price` is the default amount for a new work. */
export type WorkCategory = {
  id: string
  name: string
  /** Decimal(12,2) as a number — two decimals at most. */
  price: number
  /** Inactive: kept on the works that use it, but not offered for new works. */
  isActive: boolean
  /** Whether its items take teeth on the chart. */
  toothSelection: ToothSelection
  /** PER_TOOTH (only with REQUIRED): an item's quantity is its number of teeth. */
  quantityMode: QuantityMode
  /** `#rrggbb` on the charts; null = the app's default colour. */
  chartColor: string | null
  createdAt: string
  updatedAt: string
}

/** Fields written by create/update. */
export type WorkCategoryInput = {
  name: string
  price: number
  isActive?: boolean
  toothSelection?: ToothSelection
  quantityMode?: QuantityMode
  chartColor?: string | null
}

export type WorkCategoriesPage = Page<WorkCategory>
