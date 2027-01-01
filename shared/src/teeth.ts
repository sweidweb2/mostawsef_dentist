/**
 * Teeth of a work item, in FDI (ISO 3950) two-digit codes stored as strings:
 * adult 11–18, 21–28, 31–38, 41–48 · child (primary) 51–55, 61–65, 71–75, 81–85.
 * The first digit is the quadrant (1/5 upper right, 2/6 upper left, 3/7 lower left,
 * 4/8 lower right — the patient's sides), the second the position from the midline.
 */

/** The chart a work item's teeth were picked on. MIXED shows both sets. */
export const CHART_TYPES = ['ADULT', 'CHILD', 'MIXED'] as const
export type ChartType = (typeof CHART_TYPES)[number]

export const TOOTH_CODE_PATTERN = /^([1-4][1-8]|[5-8][1-5])$/

const run = (quadrant: number, count: number, fromMidline: boolean) => {
  const codes = Array.from({ length: count }, (_, i) => `${quadrant}${i + 1}`)
  return fromMidline ? codes : codes.reverse()
}

/**
 * The rows as the dentist faces the patient: the patient's right is on the screen's left.
 * Never mirrored for right-to-left languages.
 */
export const ADULT_UPPER = [...run(1, 8, false), ...run(2, 8, true)]
export const ADULT_LOWER = [...run(4, 8, false), ...run(3, 8, true)]
export const CHILD_UPPER = [...run(5, 5, false), ...run(6, 5, true)]
export const CHILD_LOWER = [...run(8, 5, false), ...run(7, 5, true)]

export const CHART_ROWS: Record<ChartType, readonly (readonly string[])[]> = {
  ADULT: [ADULT_UPPER, ADULT_LOWER],
  CHILD: [CHILD_UPPER, CHILD_LOWER],
  MIXED: [ADULT_UPPER, CHILD_UPPER, CHILD_LOWER, ADULT_LOWER],
}

/** Every tooth of the largest chart: no item can have more. */
export const MAX_ITEM_TEETH = ADULT_UPPER.length * 2 + CHILD_UPPER.length * 2

export const isToothCode = (code: string) => TOOTH_CODE_PATTERN.test(code)

/** Primary (baby) tooth: quadrants 5–8. */
export const isPrimaryTooth = (code: string) => Number(code[0]) >= 5

export const isUpperTooth = (code: string) => [1, 2, 5, 6].includes(Number(code[0]))

/** The patient's right side (screen left). */
export const isRightTooth = (code: string) => [1, 4, 5, 8].includes(Number(code[0]))

/** Whether a valid code belongs on the chart: adult codes on ADULT, child codes on CHILD. */
export function fitsChart(code: string, chartType: ChartType): boolean {
  if (chartType === 'MIXED') return true
  return isPrimaryTooth(code) === (chartType === 'CHILD')
}

export const TOOTH_KINDS = [
  'centralIncisor',
  'lateralIncisor',
  'canine',
  'firstPremolar',
  'secondPremolar',
  'firstMolar',
  'secondMolar',
  'thirdMolar',
] as const
export type ToothKind = (typeof TOOTH_KINDS)[number]

const PRIMARY_KINDS: ToothKind[] = [
  'centralIncisor',
  'lateralIncisor',
  'canine',
  'firstMolar',
  'secondMolar',
]

/** What kind of tooth a valid code is (primary teeth have no premolars). */
export function toothKind(code: string): ToothKind {
  const position = Number(code[1]) - 1
  return isPrimaryTooth(code) ? PRIMARY_KINDS[position]! : TOOTH_KINDS[position]!
}

/** Codes in a stable order: adult quadrants 1→4, then child 5→8, each from the midline. */
export const sortTeeth = (codes: readonly string[]) =>
  [...codes].sort((a, b) => Number(a) - Number(b))

/**
 * The chart a new item starts on, from the patient's birth date (`YYYY-MM-DD`) on `today`:
 * under 6 CHILD, 6–12 MIXED, 13 and over ADULT; ADULT when the date is unknown.
 */
export function chartTypeForAge(dateOfBirth: string | null | undefined, today: string): ChartType {
  if (!dateOfBirth) return 'ADULT'
  const [by, bm, bd] = dateOfBirth.split('-').map(Number) as [number, number, number]
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number]
  const age = ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0)
  if (age < 6) return 'CHILD'
  return age <= 12 ? 'MIXED' : 'ADULT'
}

/**
 * The chart an item's teeth belong on: only adult teeth ADULT, only primary teeth CHILD, both
 * MIXED; null without teeth. The teeth are picked on one chart for the whole work, so each item's
 * chart follows from its own teeth.
 */
export function chartTypeOfTeeth(teeth: readonly string[]): ChartType | null {
  if (teeth.length === 0) return null
  const primary = teeth.filter(isPrimaryTooth).length
  if (primary === 0) return 'ADULT'
  return primary === teeth.length ? 'CHILD' : 'MIXED'
}

/** An item's teeth as already stored (on an edit, matched by its category). */
export type SavedItemTeeth = { chartType: ChartType | null; teeth: string[]; quantity: number }

/**
 * Why an item's teeth are refused:
 * - `invalid-code`: not an FDI code;
 * - `duplicate`: a tooth twice;
 * - `chart-missing`: teeth without a chart type;
 * - `wrong-chart`: a tooth that isn't on its chart (a child tooth on ADULT, …).
 */
export type ItemTeethRefusal = 'invalid-code' | 'duplicate' | 'chart-missing' | 'wrong-chart'

export type ResolvedItemTeeth =
  | { ok: true; chartType: ChartType | null; teeth: string[]; quantity: number }
  | { ok: false; reason: ItemTeethRefusal }

/**
 * An item's teeth as they will be stored — or why they are refused. Every work item may take
 * teeth (none is fine too); the quantity is always typed, never derived from the teeth.
 * - `teeth` absent keeps the saved teeth (and their chart); `[]` clears them.
 */
export function resolveItemTeeth(
  input: { chartType?: ChartType | null; teeth?: readonly string[]; quantity: number },
  saved: SavedItemTeeth | null,
): ResolvedItemTeeth {
  const sent = input.teeth !== undefined
  const teeth = sent ? [...input.teeth!] : [...(saved?.teeth ?? [])]
  let chartType = sent ? (input.chartType ?? null) : (saved?.chartType ?? null)

  if (sent) {
    if (teeth.some((code) => !isToothCode(code))) return { ok: false, reason: 'invalid-code' }
    if (new Set(teeth).size !== teeth.length) return { ok: false, reason: 'duplicate' }
    if (teeth.length > 0 && !chartType) return { ok: false, reason: 'chart-missing' }
    if (chartType && teeth.some((code) => !fitsChart(code, chartType!))) {
      return { ok: false, reason: 'wrong-chart' }
    }
  }
  if (teeth.length === 0) chartType = null
  return { ok: true, chartType, teeth: sortTeeth(teeth), quantity: input.quantity }
}

/** One time a tooth was treated: the item, its work and who did it. */
export type ToothHistoryEntry = {
  workItemId: string
  workId: string
  /** When the work was recorded. */
  createdAt: string
  /** Wall-clock `YYYY-MM-DD` the tooth was done (the list's order, newest first). */
  addedOn: string
  chartType: ChartType
  workCategory: { id: string; name: string }
  doctor: { id: string; name: string }
}

/** One item done on a tooth, as the patient chart's tooltip shows it. */
export type ToothTreatment = {
  workItemId: string
  workId: string
  workCategory: { id: string; name: string }
  /** Wall-clock `YYYY-MM-DD` the tooth was done. */
  addedOn: string
  doctor: { id: string; name: string }
}

/** A treated tooth's latest treatments (newest first) and how many it has in all. */
export type ToothTreatments = { latest: ToothTreatment[]; total: number }

/** Most treatments sent per tooth for the tooltip (the rest are counted; a click lists all). */
export const TOOTH_TOOLTIP_LIMIT = 5
