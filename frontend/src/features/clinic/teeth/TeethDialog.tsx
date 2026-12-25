import { useEffect, useState } from 'react'
import { CHART_TYPES, type ChartType, fitsChart } from '@shared/teeth'
import { Eraser } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useI18n } from '@/i18n'

import { ConfirmDialog } from '../components/ConfirmDialog'
import { ToothChart } from './ToothChart'
import { teethList } from './toothNames'

/** What the dialog edits: one work item's teeth. */
export type TeethDialogState = {
  /** The item's category, shown in the title. */
  categoryName: string
  /** The saved chart, or the default for a new item (from the patient's age). */
  chartType: ChartType
  teeth: string[]
  color: string
  /** REQUIRED: can't be saved without a tooth. */
  isRequired: boolean
  /** PER_TOOTH: tells the user the quantity follows the teeth. */
  isPerTooth: boolean
  /** Saved teeth flash once when it opens. */
  hasSavedTeeth: boolean
  /**
   * The category no longer takes teeth (NONE) but the item kept old ones: they can be seen and
   * cleared, not changed.
   */
  isLocked: boolean
} | null

type TeethDialogProps = {
  state: TeethDialogState
  onClose: () => void
  onSave: (value: { chartType: ChartType; teeth: string[] }) => void
}

/** Pick the teeth of one work item on the chart. Saving closes it; the work form goes on. */
export function TeethDialog({ state, onClose, onSave }: TeethDialogProps) {
  const { t } = useI18n()
  const [chartType, setChartType] = useState<ChartType>('ADULT')
  const [teeth, setTeeth] = useState<string[]>([])
  const [pendingChart, setPendingChart] = useState<ChartType | null>(null)

  useEffect(() => {
    if (!state) return
    setChartType(state.chartType)
    setTeeth(state.teeth)
    setPendingChart(null)
  }, [state])

  if (!state) return <Dialog open={false} />

  const dropped = (next: ChartType) => teeth.filter((code) => !fitsChart(code, next))

  function switchChart(next: ChartType) {
    if (next === chartType) return
    if (dropped(next).length > 0) {
      setPendingChart(next)
      return
    }
    setChartType(next)
  }

  function confirmSwitch() {
    if (!pendingChart) return
    setTeeth(teeth.filter((code) => fitsChart(code, pendingChart)))
    setChartType(pendingChart)
    setPendingChart(null)
  }

  const isMissing = state.isRequired && teeth.length === 0

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('teeth.dialogTitle', { name: state.categoryName })}</DialogTitle>
          <DialogDescription>
            {state.isLocked
              ? t('teeth.lockedHint')
              : state.isPerTooth
                ? t('teeth.perToothHint')
                : t('teeth.dialogDescription')}
          </DialogDescription>
        </DialogHeader>

        <Tabs value={chartType} onValueChange={(v) => switchChart(v as ChartType)}>
          <TabsList aria-label={t('teeth.chartType')}>
            {CHART_TYPES.map((type) => (
              <TabsTrigger key={type} value={type} disabled={state.isLocked}>
                {t(`teeth.charts.${type}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <ToothChart
          // A new chart type is a new drawing: no flash, fresh focus.
          key={chartType}
          chartType={chartType}
          value={teeth}
          onChange={setTeeth}
          readOnly={state.isLocked}
          color={state.color}
          flashOnOpen={state.hasSavedTeeth && chartType === state.chartType}
          label={t('teeth.chartLabel', { name: state.categoryName })}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p aria-live="polite" data-testid="teeth-selected">
            <span className="text-muted-foreground">{t('teeth.selected')}: </span>
            {teeth.length > 0 ? (
              <bdi dir="ltr" className="font-medium tabular-nums">
                {teethList(teeth)}
              </bdi>
            ) : (
              <span className="text-muted-foreground">{t('teeth.none')}</span>
            )}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={teeth.length === 0}
            onClick={() => setTeeth([])}
          >
            <Eraser aria-hidden />
            {t('teeth.clear')}
          </Button>
        </div>
        {isMissing ? (
          <p role="status" className="text-sm text-destructive">
            {t('teeth.requiredHint')}
          </p>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="button" disabled={isMissing} onClick={() => onSave({ chartType, teeth })}>
            {t('teeth.save')}
          </Button>
        </DialogFooter>
      </DialogContent>

      <ConfirmDialog
        open={pendingChart !== null}
        title={t('teeth.switchTitle')}
        description={t('teeth.switchWarning', {
          teeth: pendingChart ? teethList(dropped(pendingChart)) : '',
        })}
        confirmLabel={t('teeth.switchConfirm')}
        onConfirm={confirmSwitch}
        onCancel={() => setPendingChart(null)}
        destructive
      />
    </Dialog>
  )
}
