import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from 'cn'

import { useI18n } from '@/i18n'
import type { AppointmentStatus } from '@/services/appointments'

import type { StatusCounts } from '../appointments/status'
import { STATUS_META, STATUS_ORDER } from '../appointments/status'
import { countTicks, dayTicks, formatMonthDay } from './month'

/**
 * Status colors are shared with the calendar (color follows the status everywhere), but
 * green/red are hard to tell apart for color-blind readers — so every line also gets its own
 * dash pattern, mirrored in the legend and tooltip keys.
 */
const STATUS_DASH: Record<AppointmentStatus, string | undefined> = {
  COMPLETED: undefined,
  PENDING: '6 4',
  MISSED: '1 4',
  CANCELLED: '10 4 2 4',
}

const HEIGHT = 200
const MARGIN = { top: 10, right: 12, bottom: 24, left: 30 }

/** Width of the element, kept in sync with resizes (labels stay crisp — no viewBox scaling). */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(el.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

function LineKey({ status }: { status: AppointmentStatus }) {
  return (
    <svg width="18" height="8" aria-hidden className="shrink-0">
      <line
        x1="1"
        x2="17"
        y1="4"
        y2="4"
        stroke={STATUS_META[status].color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={STATUS_DASH[status]}
      />
    </svg>
  )
}

type DoctorStatsChartProps = {
  /** `YYYY-MM` */
  month: string
  counts: StatusCounts
  /** Accessible name, e.g. the doctor's name. */
  label: string
  className?: string
}

/**
 * Appointments per day for one month, one line per status, with a crosshair tooltip.
 * The plot keeps days left → right in Arabic too (a numeric time axis, like the calendar's
 * dates); its legend and tooltip text follow the screen's language.
 */
export function DoctorStatsChart({ month, counts, label, className }: DoctorStatsChartProps) {
  const { t, dir, intl } = useI18n()
  const [containerRef, width] = useWidth<HTMLDivElement>()
  const [activeDay, setActiveDay] = useState<number | null>(null)

  const days = counts.PENDING.length
  const totals = useMemo(
    () =>
      Object.fromEntries(
        STATUS_ORDER.map((s) => [s, counts[s].reduce((sum, n) => sum + n, 0)]),
      ) as Record<AppointmentStatus, number>,
    [counts],
  )
  const yTicks = useMemo(
    () => countTicks(Math.max(0, ...STATUS_ORDER.flatMap((s) => counts[s]))),
    [counts],
  )
  const yMax = yTicks[yTicks.length - 1] ?? 4

  const innerW = Math.max(0, width - MARGIN.left - MARGIN.right)
  const innerH = HEIGHT - MARGIN.top - MARGIN.bottom
  const x = (day: number) => MARGIN.left + (days > 1 ? ((day - 1) / (days - 1)) * innerW : 0)
  const y = (value: number) => MARGIN.top + innerH - (value / yMax) * innerH

  const path = (series: number[]) =>
    series.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`).join('')

  function dayAt(event: PointerEvent<SVGRectElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = (event.clientX - rect.left) / Math.max(1, rect.width)
    return Math.min(days, Math.max(1, Math.round(ratio * (days - 1)) + 1))
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = activeDay ?? 1
    const next =
      event.key === 'ArrowRight'
        ? Math.min(days, current + 1)
        : event.key === 'ArrowLeft'
          ? Math.max(1, current - 1)
          : event.key === 'Home'
            ? 1
            : event.key === 'End'
              ? days
              : null
    if (next === null) return
    event.preventDefault()
    setActiveDay(next)
  }

  const tooltipLeft = activeDay ? x(activeDay) : 0
  const flipTooltip = tooltipLeft > width / 2

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label={t('doctors.legend')}>
        {STATUS_ORDER.map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <LineKey status={s} />
            <span className="text-muted-foreground">{t(`appointmentStatus.${s}`)}</span>
            <span className="font-medium text-foreground tabular-nums">{totals[s]}</span>
          </li>
        ))}
      </ul>

      <div
        ref={containerRef}
        role="group"
        tabIndex={0}
        dir="ltr"
        aria-label={t('doctors.chartLabel', { name: label })}
        className="relative rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        style={{ height: HEIGHT }}
        onKeyDown={onKeyDown}
        onFocus={() => setActiveDay((d) => d ?? 1)}
        onBlur={() => setActiveDay(null)}
      >
        {width > 0 ? (
          <svg width={width} height={HEIGHT} aria-hidden className="block overflow-visible">
            {yTicks.map((t) => (
              <g key={t}>
                <line
                  x1={MARGIN.left}
                  x2={width - MARGIN.right}
                  y1={y(t)}
                  y2={y(t)}
                  className="stroke-border"
                  strokeWidth={1}
                />
                <text
                  x={MARGIN.left - 8}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-muted-foreground text-[11px] tabular-nums"
                >
                  {t}
                </text>
              </g>
            ))}
            {dayTicks(days).map((d) => (
              <text
                key={d}
                x={x(d)}
                y={HEIGHT - 6}
                textAnchor="middle"
                className="fill-muted-foreground text-[11px] tabular-nums"
              >
                {d}
              </text>
            ))}

            {activeDay ? (
              <line
                x1={x(activeDay)}
                x2={x(activeDay)}
                y1={MARGIN.top}
                y2={MARGIN.top + innerH}
                className="stroke-muted-foreground/60"
                strokeWidth={1}
              />
            ) : null}

            {STATUS_ORDER.map((s) => (
              <path
                key={s}
                d={path(counts[s])}
                fill="none"
                stroke={STATUS_META[s].color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={STATUS_DASH[s]}
              />
            ))}

            {activeDay
              ? STATUS_ORDER.map((s) => (
                  <circle
                    key={s}
                    cx={x(activeDay)}
                    cy={y(counts[s][activeDay - 1] ?? 0)}
                    r={4}
                    fill={STATUS_META[s].color}
                    className="stroke-card"
                    strokeWidth={2}
                  />
                ))
              : null}

            {/* Hit area: the whole plot, so the pointer only has to find the day. */}
            <rect
              x={MARGIN.left}
              y={MARGIN.top}
              width={innerW}
              height={innerH}
              fill="transparent"
              onPointerMove={(e) => setActiveDay(dayAt(e))}
              onPointerLeave={() => setActiveDay(null)}
            />
          </svg>
        ) : null}

        {activeDay ? (
          <div
            role="status"
            dir={dir}
            className="pointer-events-none absolute top-0 z-10 min-w-36 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
            style={flipTooltip ? { right: width - tooltipLeft + 12 } : { left: tooltipLeft + 12 }}
          >
            <p className="mb-1.5 font-medium">{formatMonthDay(month, activeDay, intl)}</p>
            <ul className="flex flex-col gap-1">
              {STATUS_ORDER.map((s) => (
                <li key={s} className="flex items-center gap-2">
                  <LineKey status={s} />
                  <span className="font-semibold tabular-nums">
                    {counts[s][activeDay - 1] ?? 0}
                  </span>
                  <span className="text-muted-foreground">{t(`appointmentStatus.${s}`)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  )
}
