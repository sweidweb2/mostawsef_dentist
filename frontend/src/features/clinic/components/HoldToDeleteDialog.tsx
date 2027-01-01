import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/i18n'

/** How long the delete button must be held down. */
export const HOLD_MS = 1200

type HoldToDeleteDialogProps = {
  open: boolean
  title: string
  /** What goes with the delete (counts, money, settled days). */
  description: ReactNode
  /** The hold button's text, e.g. "Delete work". */
  confirmLabel: string
  /** The delete is running: the button waits. */
  isBusy?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/**
 * The confirmation before deleting for good (a patient, a work, with everything that is theirs):
 * the user types the delete word, then holds the button down until it fills. Letting go early
 * cancels the hold. Enter or Space held down works the same from the keyboard.
 */
export function HoldToDeleteDialog({
  open,
  title,
  description,
  confirmLabel,
  isBusy = false,
  onConfirm,
  onCancel,
}: HoldToDeleteDialogProps) {
  const { t } = useI18n()
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && !isBusy && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription render={<div />}>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {/* Its own component: the typed word is gone when the dialog closes. */}
        <HoldToDeleteBody
          confirmLabel={confirmLabel}
          isBusy={isBusy}
          onConfirm={onConfirm}
          cancelLabel={t('common.cancel')}
        />
      </AlertDialogContent>
    </AlertDialog>
  )
}

function HoldToDeleteBody({
  confirmLabel,
  cancelLabel,
  isBusy,
  onConfirm,
}: {
  confirmLabel: string
  cancelLabel: string
  isBusy: boolean
  onConfirm: () => void
}) {
  const { t } = useI18n()
  const inputId = useId()
  const hintId = useId()
  const word = t('common.deleteWord')
  const [typed, setTyped] = useState('')
  const [isHolding, setIsHolding] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const isTyped = typed.trim().toLocaleLowerCase() === word.toLocaleLowerCase()
  const canHold = isTyped && !isBusy

  useEffect(() => () => clearTimeout(timer.current), [])

  function start() {
    if (!canHold || timer.current !== undefined) return
    setIsHolding(true)
    timer.current = setTimeout(() => {
      timer.current = undefined
      setIsHolding(false)
      onConfirm()
    }, HOLD_MS)
  }

  function stop() {
    clearTimeout(timer.current)
    timer.current = undefined
    setIsHolding(false)
  }

  const isHoldKey = (event: KeyboardEvent) => event.key === 'Enter' || event.key === ' '

  return (
    <>
      <Field>
        <FieldLabel htmlFor={inputId}>{t('common.typeToDelete', { word })}</FieldLabel>
        <Input
          id={inputId}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          disabled={isBusy}
          aria-describedby={hintId}
        />
        <FieldDescription id={hintId}>
          {isTyped ? t('common.holdToDelete') : t('common.typeFirst', { word })}
        </FieldDescription>
      </Field>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={isBusy}>{cancelLabel}</AlertDialogCancel>
        <Button
          type="button"
          variant="destructive"
          disabled={!canHold}
          aria-describedby={hintId}
          className="relative touch-none overflow-hidden"
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.currentTarget.setPointerCapture(event.pointerId)
            start()
          }}
          onPointerUp={stop}
          onPointerCancel={stop}
          onLostPointerCapture={stop}
          onKeyDown={(event) => {
            if (!isHoldKey(event)) return
            event.preventDefault()
            if (!event.repeat) start()
          }}
          onKeyUp={(event) => isHoldKey(event) && stop()}
          onBlur={stop}
          onContextMenu={(event) => event.preventDefault()}
        >
          {/* Fills from the reading start while held; snaps back when let go. */}
          <span
            aria-hidden
            className="absolute inset-y-0 start-0 bg-destructive/30 ease-linear motion-safe:transition-[width]"
            style={{
              width: isHolding ? '100%' : '0%',
              transitionDuration: isHolding ? `${HOLD_MS}ms` : '0ms',
            }}
          />
          <Trash2 aria-hidden className="relative" />
          <span className="relative">{isBusy ? t('common.deleting') : confirmLabel}</span>
        </Button>
      </AlertDialogFooter>
    </>
  )
}
