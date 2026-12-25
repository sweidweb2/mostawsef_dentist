/**
 * Teeth of a work item, in FDI (ISO 3950) two-digit codes stored as strings:
 * adult 11–18, 21–28, 31–38, 41–48 · child (primary) 51–55, 61–65, 71–75, 81–85.
 * The first digit is the quadrant (1/5 upper right, 2/6 upper left, 3/7 lower left,
 * 4/8 lower right — the patient's sides), the second the position from the midline.
 */

/** The chart a work item's teeth were picked on. MIXED shows both sets. */
export const CHART_TYPES = ['ADULT', 'CHILD', 'MIXED'] as const
export type ChartType = (typeof CHART_TYPES)[number]

/** Whether a category's items take teeth: never, may, or must. */
export const TOOTH_SELECTIONS = ['NONE', 'OPTIONAL', 'REQUIRED'] as const
export type ToothSelection = (typeof TOOTH_SELECTIONS)[number]

/** MANUAL: the quantity is typed. PER_TOOTH: it is the number of teeth (REQUIRED only). */
export const QUANTITY_MODES = ['MANUAL', 'PER_TOOTH'] as const
export type QuantityMode = (typeof QUANTITY_MODES)[number]

export const TOOTH_CODE_PATTERN = /^([1-4][1-8]|[5-8][1-5])$/

/** A category colour on the chart: `#rrggbb`. */
export const CHART_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/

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

/** A category's tooth settings, as the item rule reads them. */
export type ToothSettings = { toothSelection: ToothSelection; quantityMode: QuantityMode }

/** An item's teeth as already stored (on an edit, matched by its category). */
export type SavedItemTeeth = { chartType: ChartType | null; teeth: string[]; quantity: number }

/**
 * Why an item's teeth are refused:
 * - `invalid-code`: not an FDI code;
 * - `duplicate`: a tooth twice;
 * - `chart-missing`: teeth without a chart type;
 * - `wrong-chart`: a tooth that isn't on its chart (a child tooth on ADULT, …);
 * - `teeth-required`: none, on a REQUIRED category (a new item, or clearing saved teeth);
 * - `teeth-not-allowed`: new teeth on a NONE category.
 */
export type ItemTeethRefusal =
  | 'invalid-code'
  | 'duplicate'
  | 'chart-missing'
  | 'wrong-chart'
  | 'teeth-required'
  | 'teeth-not-allowed'

export type ResolvedItemTeeth =
  | { ok: true; chartType: ChartType | null; teeth: string[]; quantity: number }
  | { ok: false; reason: ItemTeethRefusal }

const sameTeeth = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && sortTeeth(a).every((code, i) => code === sortTeeth(b)[i])

/**
 * An item's teeth and quantity as they will be stored — or why they are refused.
 * - `teeth` absent keeps the saved teeth (and their chart); `[]` clears them.
 * - Teeth already saved stay valid even if the category's settings changed since: a NONE
 *   category keeps them, a REQUIRED one doesn't refuse an old item that never had any.
 * - PER_TOOTH: once the item has teeth, its quantity is their count — taken when the teeth
 *   change; an item whose teeth are unchanged keeps its stored quantity (a settings change
 *   alone never alters an item).
 */
export function resolveItemTeeth(
  input: { chartType?: ChartType | null; teeth?: readonly string[]; quantity: number },
  category: ToothSettings,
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

  const unchanged = saved !== null && sameTeeth(teeth, saved.teeth) && chartType === saved.chartType
  if (category.toothSelection === 'NONE' && teeth.length > 0 && !unchanged) {
    return { ok: false, reason: 'teeth-not-allowed' }
  }
  const hadTeeth = saved !== null && saved.teeth.length > 0
  if (category.toothSelection === 'REQUIRED' && teeth.length === 0 && (!saved || hadTeeth)) {
    return { ok: false, reason: 'teeth-required' }
  }

  let quantity = input.quantity
  if (category.quantityMode === 'PER_TOOTH' && teeth.length > 0) {
    quantity = unchanged && saved ? saved.quantity : teeth.length
  }
  return { ok: true, chartType, teeth: sortTeeth(teeth), quantity }
}

/** One time a tooth was treated: the item, its work and who did it. */
export type ToothHistoryEntry = {
  workItemId: string
  workId: string
  /** When the work was recorded. */
  createdAt: string
  chartType: ChartType
  workCategory: { id: string; name: string }
  doctor: { id: string; name: string }
}
