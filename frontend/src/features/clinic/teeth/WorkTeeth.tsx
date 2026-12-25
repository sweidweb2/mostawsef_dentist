import { useState } from 'react'
import type { ChartType } from '@shared/teeth'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useI18n } from '@/i18n'
import type { Work, WorkItem } from '@/services/works'

import { ToothChart } from './ToothChart'
import { DEFAULT_TOOTH_COLOR, itemColors } from './toothColors'
import { ToothIcon } from './ToothIcon'
import { teethList } from './toothNames'

/** The chart that shows every one of the items' teeth: MIXED as soon as they differ. */
function combinedChart(items: readonly WorkItem[]): ChartType {
  const types = new Set(items.map((i) => i.chartType).filter((c): c is ChartType => c !== null))
  if (types.size === 1) return [...types][0]!
  return types.size === 0 ? 'ADULT' : 'MIXED'
}

/** One read-only chart for the whole work: teeth coloured by category, with a legend. */
export function WorkTeethOverview({ work }: { work: Work }) {
  const { t } = useI18n()
  const withTeeth = work.items.filter((item) => item.teeth.length > 0)
  if (withTeeth.length === 0) return null

  const colors = itemColors(work)
  const fills: Record<string, string[]> = {}
  for (const item of withTeeth) {
    for (const code of item.teeth) (fills[code] ??= []).push(colors.get(item.id)!)
  }

  return (
    <section aria-labelledby="work-teeth" className="flex flex-col gap-2">
      <h3 id="work-teeth" className="font-medium">
        {t('teeth.title')}
      </h3>
      <ToothChart
        chartType={combinedChart(withTeeth)}
        value={Object.keys(fills)}
        fills={fills}
        readOnly
        label={t('teeth.workChartLabel')}
      />
      <ul aria-label={t('teeth.legend')} className="flex flex-col gap-1 text-sm">
        {withTeeth.map((item) => (
          <li key={item.id} className="flex items-center gap-2">
            <span
              aria-hidden
              className="size-3 shrink-0 rounded-sm border"
              style={{ backgroundColor: colors.get(item.id) }}
            />
            <span className="font-medium">{item.workCategory.name}</span>
            <bdi dir="ltr" className="text-muted-foreground tabular-nums">
              {teethList(item.teeth)}
            </bdi>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** A button that shows one item's teeth on a read-only chart. */
export function ItemTeethButton({ item, color }: { item: WorkItem; color?: string }) {
  const { t } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const name = item.workCategory.name
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t('teeth.show', { name })}
        title={t('teeth.show', { name })}
        onClick={() => setIsOpen(true)}
      >
        <ToothIcon aria-hidden />
      </Button>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t('teeth.dialogTitle', { name })}</DialogTitle>
            <DialogDescription>
              {t('teeth.teethLabel')}: <bdi dir="ltr">{teethList(item.teeth)}</bdi>
            </DialogDescription>
          </DialogHeader>
          <ToothChart
            chartType={item.chartType ?? 'ADULT'}
            value={item.teeth}
            readOnly
            flashOnOpen
            color={color ?? item.workCategory.chartColor ?? DEFAULT_TOOTH_COLOR}
            label={t('teeth.chartLabel', { name })}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}
