import {
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useId,
  useState,
} from 'react'
import {
  CHART_ROWS,
  type ChartType,
  isPrimaryTooth,
  isRightTooth,
  isUpperTooth,
  toothKind,
} from '@shared/teeth'
import { cn } from 'cn'

import { useI18n } from '@/i18n'

import { PRIMARY_SCALE, TOOTH_ART, TOOTH_TONES } from './toothArt'
import { DEFAULT_TOOTH_COLOR } from './toothColors'
import { toothName } from './toothNames'

const GAP = 3
const MIDLINE = 16
const LABEL = 15
const ROW_GAP = 8
const ARCH_GAP = 14
const PAD = 6

type ToothChartProps = {
  chartType: ChartType
  /** Selected (or, read-only, coloured) teeth. */
  value: readonly string[]
  /** Clicking a tooth toggles it. Absent (or `readOnly`) = nothing toggles. */
  onChange?: (next: string[]) => void
  /** Read-only charts whose teeth open something (e.g. the tooth's history). */
  onToothClick?: (code: string) => void
  readOnly?: boolean
  /** Colour of selected crowns. */
  color?: string
  /** Per-tooth colours (several = stripes), overriding `color`: one chart for several items. */
  fills?: Readonly<Record<string, readonly string[]>>
  /** The tooth whose details are shown next to the chart (outlined). */
  activeTooth?: string | null
  /** Flash the selected teeth for about 2 seconds when the chart opens (not with reduced motion). */
  flashOnOpen?: boolean
  /**
   * A tooth was pointed at (mouse or touch) or focused, or left (`code` null). `anchor` is its box
   * on screen, to place a card next to it. A touch never reports leaving (it has no hover).
   */
  onToothPeek?: (peek: { code: string; anchor: DOMRect } | null) => void
  /** Accessible name of the chart. */
  label: string
  className?: string
}

type Placed = { code: string; x: number; y: number; width: number; height: number; upper: boolean }

/** Where every tooth goes: rows centred, the patient's right on the screen's left. */
function layout(chartType: ChartType) {
  const rows = CHART_ROWS[chartType]
  const sized = rows.map((row) =>
    row.map((code) => {
      const scale = isPrimaryTooth(code) ? PRIMARY_SCALE : 1
      return { code, width: TOOTH_ART[toothKind(code)].width * scale, height: 100 * scale }
    }),
  )
  const rowWidth = (row: { width: number }[]) =>
    row.reduce((sum, t) => sum + t.width, 0) + GAP * (row.length - 2) + MIDLINE
  const width = Math.max(...sized.map(rowWidth)) + PAD * 2

  const placed: Placed[] = []
  let y = PAD
  let lastUpper = true
  sized.forEach((row) => {
    const upper = isUpperTooth(row[0]!.code)
    if (lastUpper && !upper) y += ARCH_GAP
    lastUpper = upper
    const height = Math.max(...row.map((t) => t.height))
    // Upper rows: tooth then its number; lower rows: number then tooth.
    const toothY = upper ? y : y + LABEL
    let x = (width - rowWidth(row)) / 2
    row.forEach((tooth, i) => {
      placed.push({ ...tooth, x, y: toothY + (upper ? height - tooth.height : 0), upper })
      x += tooth.width + (i === row.length / 2 - 1 ? MIDLINE : GAP)
    })
    y += height + LABEL + ROW_GAP
  })
  return { placed, width, height: y - ROW_GAP + PAD }
}

/**
 * Interactive tooth chart (odontogram), FDI numbering. Knows nothing about works: it shows
 * `value` and reports toggles. Always laid out left-to-right as the dentist faces the patient,
 * also in Arabic (never mirrored).
 */
export function ToothChart({
  chartType,
  value,
  onChange,
  onToothClick,
  readOnly = false,
  color = DEFAULT_TOOTH_COLOR,
  fills,
  activeTooth,
  flashOnOpen = false,
  onToothPeek,
  label,
  className,
}: ToothChartProps) {
  const { t } = useI18n()
  const uid = useId().replace(/:/g, '')
  const [isFlashing, setIsFlashing] = useState(flashOnOpen && value.length > 0)
  useEffect(() => {
    if (!isFlashing) return
    const timer = setTimeout(() => setIsFlashing(false), 2000)
    return () => clearTimeout(timer)
  }, [isFlashing])

  const { placed, width, height } = layout(chartType)
  const selected = new Set(value)
  const canToggle = !readOnly && onChange !== undefined
  const isClickable = canToggle || onToothClick !== undefined

  function activate(code: string) {
    if (canToggle) {
      onChange(selected.has(code) ? value.filter((c) => c !== code) : [...value, code])
    } else {
      onToothClick?.(code)
    }
  }

  function onKeyDown(event: KeyboardEvent, code: string) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      activate(code)
    }
  }

  const midX = width / 2

  const peek = (event: PointerEvent<SVGGElement> | FocusEvent<SVGGElement>, code: string) =>
    onToothPeek?.({ code, anchor: event.currentTarget.getBoundingClientRect() })
  const unpeek = (event: PointerEvent<SVGGElement> | FocusEvent<SVGGElement>) => {
    if ('pointerType' in event && event.pointerType === 'touch') return
    onToothPeek?.(null)
  }

  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      {/* The patient's sides: their right is on the screen's left, in every language. */}
      <div className="flex justify-between text-xs text-muted-foreground" dir="ltr">
        <span>{t('teeth.patientRight')}</span>
        <span>{t('teeth.patientLeft')}</span>
      </div>
      <div className="overflow-x-auto pb-1" dir="ltr">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label={label}
          // Teeth stay big enough to tap: narrow screens scroll sideways. Display-only charts
          // just shrink.
          className={cn(
            'h-auto w-full',
            !isClickable
              ? 'min-w-[300px]'
              : chartType === 'CHILD'
                ? 'min-w-[340px]'
                : 'min-w-[560px]',
          )}
        >
          <defs>
            <linearGradient id={`${uid}-enamel`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor={TOOTH_TONES.enamelDark} />
              <stop offset="0.35" stopColor={TOOTH_TONES.enamelLight} />
              <stop offset="1" stopColor={TOOTH_TONES.enamelDark} />
            </linearGradient>
            <linearGradient id={`${uid}-root`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={TOOTH_TONES.rootDark} />
              <stop offset="1" stopColor={TOOTH_TONES.rootLight} />
            </linearGradient>
          </defs>

          <line
            x1={midX}
            x2={midX}
            y1={PAD}
            y2={height - PAD}
            className="stroke-border"
            strokeDasharray="3 4"
          />

          {placed.map((tooth) => {
            const art = TOOTH_ART[toothKind(tooth.code)]
            const scale = tooth.width / art.width
            const mirror = !isRightTooth(tooth.code)
            // Upper teeth are drawn as they are; lower ones flipped (roots down).
            const transform = `translate(${tooth.x + (mirror ? tooth.width : 0)} ${
              tooth.y + (tooth.upper ? 0 : tooth.height)
            }) scale(${mirror ? -scale : scale} ${tooth.upper ? scale : -scale})`
            const isSelected = selected.has(tooth.code)
            const colors = isSelected ? (fills?.[tooth.code] ?? [color]) : []
            const name = toothName(tooth.code, t)
            const numberY = tooth.upper ? tooth.y + tooth.height + 11 : tooth.y - 4
            const isActive = activeTooth === tooth.code

            return (
              <g
                key={tooth.code}
                data-tooth={tooth.code}
                data-selected={isSelected || undefined}
                role={isClickable ? 'button' : 'img'}
                tabIndex={isClickable ? 0 : undefined}
                aria-pressed={canToggle ? isSelected : isClickable ? isActive : undefined}
                aria-label={`${tooth.code} · ${name}`}
                onClick={isClickable ? () => activate(tooth.code) : undefined}
                onKeyDown={isClickable ? (e) => onKeyDown(e, tooth.code) : undefined}
                onPointerEnter={onToothPeek ? (e) => peek(e, tooth.code) : undefined}
                onPointerLeave={onToothPeek ? unpeek : undefined}
                onFocus={onToothPeek ? (e) => peek(e, tooth.code) : undefined}
                onBlur={onToothPeek ? unpeek : undefined}
                className={cn('group outline-none', isClickable && 'cursor-pointer')}
              >
                {/* The host's card replaces the browser's own tooltip when it peeks. */}
                {onToothPeek ? null : <title>{`${tooth.code} · ${name}`}</title>}
                {/* Focus / active ring, and a wide hit area for small fingers. */}
                <rect
                  x={tooth.x - GAP / 2}
                  y={Math.min(tooth.y, numberY - 11)}
                  width={tooth.width + GAP}
                  height={tooth.height + LABEL}
                  rx={4}
                  className={cn(
                    'fill-transparent stroke-ring stroke-2 opacity-0 group-focus-visible:opacity-100',
                    isActive && 'opacity-100',
                  )}
                />
                <g transform={transform}>
                  {art.roots.map((d) => (
                    <path
                      key={d}
                      d={d}
                      fill={`url(#${uid}-root)`}
                      stroke={TOOTH_TONES.outline}
                      strokeWidth={0.9}
                    />
                  ))}
                  {colors.length > 1 ? (
                    <>
                      <clipPath id={`${uid}-clip-${tooth.code}`}>
                        <path d={art.crown} />
                      </clipPath>
                      <g clipPath={`url(#${uid}-clip-${tooth.code})`}>
                        {colors.map((c, i) => (
                          <rect
                            key={`${c}-${i}`}
                            x={(art.width / colors.length) * i}
                            y={40}
                            width={art.width / colors.length + 0.5}
                            height={65}
                            fill={c}
                          />
                        ))}
                      </g>
                      <path
                        d={art.crown}
                        fill="none"
                        stroke={TOOTH_TONES.outline}
                        strokeWidth={1}
                      />
                    </>
                  ) : (
                    <path
                      d={art.crown}
                      fill={colors[0] ?? `url(#${uid}-enamel)`}
                      stroke={TOOTH_TONES.outline}
                      strokeWidth={1}
                      className={cn(isSelected && isFlashing && 'motion-safe:animate-pulse')}
                    />
                  )}
                  {art.details.map((d) => (
                    <path
                      key={d}
                      d={d}
                      fill="none"
                      stroke={isSelected ? '#ffffff' : TOOTH_TONES.detail}
                      strokeOpacity={isSelected ? 0.55 : 1}
                      strokeWidth={0.9}
                      strokeLinecap="round"
                    />
                  ))}
                  <path d={art.highlight} fill="#ffffff" opacity={isSelected ? 0.3 : 0.55} />
                  {/* Hover: a light veil over the crown. */}
                  {isClickable ? (
                    <path
                      d={art.crown}
                      className="fill-foreground opacity-0 transition-opacity group-hover:opacity-10"
                    />
                  ) : null}
                </g>
                <text
                  x={tooth.x + tooth.width / 2}
                  y={numberY}
                  textAnchor="middle"
                  className={cn(
                    'fill-muted-foreground text-[10px] tabular-nums',
                    (isSelected || isActive) && 'fill-foreground font-semibold',
                  )}
                >
                  {tooth.code}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}
