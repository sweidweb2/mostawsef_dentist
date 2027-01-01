import { useState } from 'react'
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
import { SidePanelBody, SidePanelFooter, SidePanelHeader } from '../components/SidePanel'
import { useUnsavedChanges } from '../components/useUnsavedChanges'
import { ToothChart } from './ToothChart'
import { teethList } from './toothNames'

/** What the picker edits: one work item's teeth. */
export type TeethDialogState = {
  /** The item's category, shown in the title. */
  categoryName: string
  /** The saved chart, or the default for a new item (from the patient's age). */
  chartType: ChartType
  teeth: string[]
  color: string
  /** Saved teeth flash once when it opens. */
  hasSavedTeeth: boolean
} | null

export type TeethValue = { chartType: ChartType; teeth: string[] }

/** A row's chart, opened by a host other than the field's own dialog (a side-panel step). */
export type TeethRequest = {
  state: NonNullable<TeethDialogState>
  onSave: (value: TeethValue) => void
}

/**
 * The picker's state and body (chart type tabs, chart, selection), framed by a dialog or by a
 * side-panel step. Starts from `state` when mounted: the frame mounts it per opening.
 */
function useTeethPicker(state: NonNullable<TeethDialogState>) {
  const { t } = useI18n()
  const [chartType, setChartType] = useState<ChartType>(state.chartType)
  const [teeth, setTeeth] = useState<string[]>(state.teeth)
  const [pendingChart, setPendingChart] = useState<ChartType | null>(null)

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

  const isDirty = chartType !== state.chartType || teeth.join() !== state.teeth.join()
  const title = t('teeth.dialogTitle', { name: state.categoryName })
  const description = t('teeth.dialogDescription')

  const body = (
    <>
      <Tabs value={chartType} onValueChange={(v) => switchChart(v as ChartType)}>
        <TabsList aria-label={t('teeth.chartType')}>
          {CHART_TYPES.map((type) => (
            <TabsTrigger key={type} value={type}>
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
    </>
  )
  return { value: { chartType, teeth }, isDirty, title, description, body }
}

type TeethDialogProps = {
  state: TeethDialogState
  onClose: () => void
  onSave: (value: TeethValue) => void
}

/** Pick the teeth of one work item on the chart. Saving closes it; the work form goes on. */
export function TeethDialog({ state, onClose, onSave }: TeethDialogProps) {
  return (
    <Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
      {state ? <TeethDialogContent state={state} onClose={onClose} onSave={onSave} /> : null}
    </Dialog>
  )
}

function TeethDialogContent({
  state,
  onClose,
  onSave,
}: TeethDialogProps & { state: NonNullable<TeethDialogState> }) {
  const { t } = useI18n()
  const picker = useTeethPicker(state)
  return (
    <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{picker.title}</DialogTitle>
        <DialogDescription>{picker.description}</DialogDescription>
      </DialogHeader>
      {picker.body}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="button" onClick={() => onSave(picker.value)}>
          {t('teeth.save')}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}

type TeethPanelStepProps = {
  request: TeethRequest
  /** Back to the work form (Cancel, back, or after saving). */
  onBack: () => void
  onClose: () => void
}

/** The same picker as a side-panel step, with back navigation instead of a stacked dialog. */
export function TeethPanelStep({ request, onBack, onClose }: TeethPanelStepProps) {
  const { t } = useI18n()
  const picker = useTeethPicker(request.state)
  const unsaved = useUnsavedChanges(picker.isDirty)
  const back = () => (picker.isDirty && unsaved ? unsaved.confirmDiscard(onBack) : onBack())
  return (
    <>
      <SidePanelHeader
        title={picker.title}
        description={picker.description}
        onBack={back}
        onClose={onClose}
      />
      <SidePanelBody>{picker.body}</SidePanelBody>
      <SidePanelFooter>
        <span />
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={back}>
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            onClick={() => {
              request.onSave(picker.value)
              onBack()
            }}
          >
            {t('teeth.save')}
          </Button>
        </div>
      </SidePanelFooter>
    </>
  )
}
