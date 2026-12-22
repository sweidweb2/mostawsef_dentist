import type { PatientBalance } from '@/services/patients'
import type { WorkBalance } from '@/services/works'

/**
 * Money colours, the same on every clinic screen:
 * - due (still to pay) → yellow
 * - refund (paid more than the lowered total) → blue
 * - settled → no colour
 */
type Tone = { row: string; card: string; badge: string; text: string }

const DUE: Tone = {
  row: 'bg-amber-50 hover:bg-amber-100/70 dark:bg-amber-500/10 dark:hover:bg-amber-500/15',
  card: 'border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10',
  badge:
    'border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/20 dark:text-amber-200',
  text: 'text-amber-700 dark:text-amber-300',
}

const REFUND: Tone = {
  row: 'bg-sky-50 hover:bg-sky-100/70 dark:bg-sky-500/10 dark:hover:bg-sky-500/15',
  card: 'border-sky-300 bg-sky-50 dark:border-sky-500/40 dark:bg-sky-500/10',
  badge:
    'border-sky-300 bg-sky-100 text-sky-900 dark:border-sky-500/40 dark:bg-sky-500/20 dark:text-sky-200',
  text: 'text-sky-700 dark:text-sky-300',
}

const NONE: Tone = { row: '', card: '', badge: '', text: '' }

export const BALANCE_TONE: Record<WorkBalance, Tone> = {
  due: DUE,
  refund: REFUND,
  settled: NONE,
}

/** A patient's colour: a refund to give back comes first (the clinic must act), then money due. */
export function patientBalanceOf(balance: PatientBalance): WorkBalance {
  if (balance.refund > 0) return 'refund'
  return balance.due > 0 ? 'due' : 'settled'
}
