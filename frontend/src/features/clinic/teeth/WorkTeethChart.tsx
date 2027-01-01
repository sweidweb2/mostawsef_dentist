import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CHART_TYPES, type ChartType, fitsChart, sortTeeth } from '@shared/teeth'
import { X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useIsMobile } from '@/hooks/use-mobile'
import { useI18n } from '@/i18n'

import { useCalendarOverlayHost } from '../components/calendarOverlayContext'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { ToothChart } from './ToothChart'
import { teethList, toothName } from './toothNames'

/** One item of the work as the chart edits it. */
export type ChartItem = {
  /** The form row's key. */
  key: string
  name: string
  color: string
  teeth: string[]
  quantity: number | null
}

type WorkTeethChartProps = {
  items: ChartItem[]
  /** The chart to start on (from the patient's age). */
  defaultChart: ChartType
  /** Each item's teeth (by row key), sorted. */
  onSave: (teeth: Record<string, string[]>) => void
  onClose: () => void
}

/**
 * The teeth of a whole work on one chart: click a tooth, then tick in the side box which of the
 * work's items were done on it (several items per tooth, several teeth per item). Teeth are a
 * reference only: quantities stay as typed (the form warns when they differ).
 *
 * Opened from the appointment's side panel it covers the calendar, same size (the panel stays
 * usable); elsewhere (the patient page, or a phone) it is a large dialog.
 */
export function WorkTeethChart(props: WorkTeethChartProps) {
  const host = useCalendarOverlayHost()
  const isMobile = useIsMobile()
  return host && !isMobile ? <OverlayFrame host={host} {...props} /> : <DialogFrame {...props} />
}

/** The chart's state and parts, framed by the overlay or the dialog. */
function useWorkTeeth({ items, defaultChart, onSave, onClose }: WorkTeethChartProps) {
  const { t } = useI18n()
  const [teeth, setTeeth] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(items.map((item) => [item.key, item.teeth])),
  )
  const all = () => Object.values(teeth).flat()
  const fitsAll = (chart: ChartType) => all().every((code) => fitsChart(code, chart))
  const [chartType, setChartType] = useState<ChartType>(() =>
    items.flatMap((i) => i.teeth).every((code) => fitsChart(code, defaultChart))
      ? defaultChart
      : 'MIXED',
  )
  /** Switching to a chart that would hide ticked teeth shows both sets instead. */
  const [keptMixed, setKeptMixed] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [askDiscard, setAskDiscard] = useState(false)

  const initial = JSON.stringify(Object.fromEntries(items.map((i) => [i.key, sortTeeth(i.teeth)])))
  const current = () => Object.fromEntries(items.map((i) => [i.key, sortTeeth(teeth[i.key] ?? [])]))
  const isDirty = JSON.stringify(current()) !== initial

  function switchChart(next: ChartType) {
    const fits = fitsAll(next)
    setChartType(fits ? next : 'MIXED')
    setKeptMixed(!fits)
  }

  function toggle(itemKey: string, tooth: string, on: boolean) {
    setTeeth((prev) => {
      const list = prev[itemKey] ?? []
      return {
        ...prev,
        [itemKey]: on
          ? [...list.filter((c) => c !== tooth), tooth]
          : list.filter((c) => c !== tooth),
      }
    })
  }

  const close = () => (isDirty ? setAskDiscard(true) : onClose())
  const save = () => onSave(current())

  // Each treated tooth coloured by its items (stripes when several).
  const fills: Record<string, string[]> = {}
  for (const item of items) {
    for (const code of teeth[item.key] ?? []) (fills[code] ??= []).push(item.color)
  }

  const title = t('teeth.workTitle')
  const description = t('teeth.workDescription')

  const body = (
    <div className="grid min-h-0 gap-4 md:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="flex min-w-0 flex-col gap-3">
        <Tabs value={chartType} onValueChange={(v) => switchChart(v as ChartType)}>
          <TabsList aria-label={t('teeth.chartType')}>
            {CHART_TYPES.map((type) => (
              <TabsTrigger key={type} value={type}>
                {t(`teeth.charts.${type}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {keptMixed ? (
          <p role="status" className="text-xs text-muted-foreground">
            {t('teeth.keptMixed')}
          </p>
        ) : null}
        <ToothChart
          key={chartType}
          chartType={chartType}
          value={Object.keys(fills)}
          fills={fills}
          readOnly
          onToothClick={(code) => setSelected(code)}
          activeTooth={selected}
          label={t('teeth.workChartLabel')}
        />
      </div>

      <aside
        aria-label={selected ? t('teeth.worksOnTooth', { tooth: selected }) : title}
        className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3 text-sm"
      >
        {items.length === 0 ? (
          <p className="text-muted-foreground">{t('teeth.noItems')}</p>
        ) : selected ? (
          <>
            <div>
              <h3 className="font-medium">{t('teeth.worksOnTooth', { tooth: selected })}</h3>
              <p className="text-xs text-muted-foreground">{toothName(selected, t)}</p>
            </div>
            <ul className="flex flex-col gap-2">
              {items.map((item) => {
                const checked = (teeth[item.key] ?? []).includes(selected)
                return (
                  <li key={item.key}>
                    <label className="flex cursor-pointer items-center gap-2">
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(on) => toggle(item.key, selected, on === true)}
                      />
                      <span
                        aria-hidden
                        className="size-3 shrink-0 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      <span dir="auto">{item.name}</span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </>
        ) : (
          <p className="text-muted-foreground">{t('teeth.boxHint')}</p>
        )}

        {/* Every item's teeth so far, with the quantity warning. */}
        {items.length > 0 ? (
          <ul
            aria-label={t('teeth.legend')}
            className="mt-auto flex flex-col gap-1.5 border-t pt-3"
          >
            {items.map((item) => {
              const list = sortTeeth(teeth[item.key] ?? [])
              const mismatch =
                list.length > 0 && item.quantity !== null && list.length !== item.quantity
              return (
                <li key={item.key} className="flex flex-col">
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="font-medium" dir="auto">
                      {item.name}
                    </span>
                  </span>
                  <span className="ps-4.5 text-xs text-muted-foreground">
                    {list.length > 0 ? (
                      <bdi dir="ltr" className="tabular-nums">
                        {teethList(list)}
                      </bdi>
                    ) : (
                      t('teeth.none')
                    )}
                  </span>
                  {mismatch ? (
                    <span className="ps-4.5 text-xs text-action-warning">
                      {t('works.items.teethMismatch', {
                        teeth: String(list.length),
                        quantity: String(item.quantity),
                      })}
                    </span>
                  ) : null}
                </li>
              )
            })}
          </ul>
        ) : null}
      </aside>

      <ConfirmDialog
        open={askDiscard}
        title={t('common.discardTitle')}
        description={t('common.discardDescription')}
        confirmLabel={t('common.discard')}
        destructive
        onConfirm={() => {
          setAskDiscard(false)
          onClose()
        }}
        onCancel={() => setAskDiscard(false)}
      />
    </div>
  )

  const actions = (
    <>
      <Button type="button" variant="outline" onClick={close}>
        {t('common.cancel')}
      </Button>
      <Button type="button" onClick={save}>
        {t('teeth.save')}
      </Button>
    </>
  )

  return { title, description, body, actions, close }
}

/** Over the calendar, its size: a labelled dialog region beside the side panel. */
function OverlayFrame({ host, ...props }: WorkTeethChartProps & { host: HTMLElement }) {
  const { t } = useI18n()
  const chart = useWorkTeeth(props)
  const titleId = useId()
  const ref = useRef<HTMLElement>(null)
  useEffect(() => ref.current?.focus(), [])

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    event.preventDefault()
    event.stopPropagation()
    chart.close()
  }

  const frame: ReactNode = (
    <section
      ref={ref}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      data-testid="work-teeth-overlay"
      className="absolute inset-0 flex flex-col border-e bg-background shadow-xl outline-none"
    >
      <header className="flex items-start gap-2 border-b px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 id={titleId} className="font-heading text-base font-medium">
            {chart.title}
          </h2>
          <p className="text-sm text-muted-foreground">{chart.description}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('common.close')}
          title={t('common.close')}
          onClick={chart.close}
        >
          <X aria-hidden />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{chart.body}</div>
      <footer className="flex justify-end gap-2 border-t bg-muted/50 px-4 py-3">
        {chart.actions}
      </footer>
    </section>
  )
  return createPortal(frame, host)
}

/** A large dialog (the patient page, and phones). */
function DialogFrame(props: WorkTeethChartProps) {
  const chart = useWorkTeeth(props)
  return (
    <Dialog open onOpenChange={(open) => !open && chart.close()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{chart.title}</DialogTitle>
          <DialogDescription>{chart.description}</DialogDescription>
        </DialogHeader>
        {chart.body}
        <DialogFooter>{chart.actions}</DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
