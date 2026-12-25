import type { PatientBalance } from '@/services/patients'
import type { WorkBalance } from '@/services/works'

/**
 * Money colours (theme tokens), the same on every clinic screen:
 * - due (still to pay) → warning (amber/yellow)
 * - refund (paid more than the lowered total) → info (blue)
 * - settled → no colour
 */
type Tone = { row: string; card: string; badge: string; text: string }

const DUE: Tone = {
  row: 'bg-action-warning-bg hover:bg-action-warning/15',
  card: 'border-action-warning/40 bg-action-warning-bg',
  badge: 'border-action-warning/40 bg-action-warning/20 text-action-warning',
  text: 'text-action-warning',
}

const REFUND: Tone = {
  row: 'bg-action-info-bg hover:bg-action-info/15',
  card: 'border-action-info/40 bg-action-info-bg',
  badge: 'border-action-info/40 bg-action-info/20 text-action-info',
  text: 'text-action-info',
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
