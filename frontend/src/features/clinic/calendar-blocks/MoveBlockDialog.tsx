import { CALENDAR_BLOCK_SCOPES } from '@shared/calendar-blocks'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useI18n } from '@/i18n'
import type { CalendarBlockScope } from '@/services/calendarBlocks'

type MoveBlockDialogProps = {
  open: boolean
  /** Moves the dragged occurrence only, it and the following ones, or the whole series. */
  onChoose: (scope: CalendarBlockScope) => void
  /** Puts the dragged occurrence back where it was. */
  onCancel: () => void
}

/** Asked after a repeating block is dragged or resized: which of its events move. */
export function MoveBlockDialog({ open, onChoose, onCancel }: MoveBlockDialogProps) {
  const { t } = useI18n()
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('calendarBlocks.moveTitle')}</DialogTitle>
          <DialogDescription>{t('calendarBlocks.moveDescription')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {CALENDAR_BLOCK_SCOPES.map((scope) => (
            <Button
              key={scope}
              type="button"
              variant={scope === 'this' ? 'default' : 'outline'}
              onClick={() => onChoose(scope)}
            >
              {t(`calendarBlocks.scopes.${scope}`)}
            </Button>
          ))}
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
