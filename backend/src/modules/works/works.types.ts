export type {
  Payment,
  PaymentInput,
  PaymentResult,
  PaymentsPage,
  Work,
  WorkBalance,
  WorkInput,
  WorkSort,
  WorksPage,
} from '../../../../shared/src/works.js'
export {
  balanceOf,
  maxPaymentAmount,
  WORK_BALANCES,
  WORK_SORTS,
} from '../../../../shared/src/works.js'

/** A work's money as the payment rule sees it, read under the work's row lock. */
export type PaymentLedger = {
  total: number
  /** Sum of all the work's payments before this write. */
  paid: number
  /** Current amount of the payment being edited/deleted; 0 for a new one. */
  previousAmount: number
  /** Amount after this write; 0 for a delete. */
  nextAmount: number
}
