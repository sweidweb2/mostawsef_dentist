import { type FormEvent, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { type Settlement, voidSettlement } from '@/services/accounting'

const MAX_REASON = 500

/** Voids a settlement with a required reason; it stays in the history and the day can be redone. */
export function VoidSettlementDialog({
  settlement,
  onClose,
}: {
  settlement: Settlement | null
  onClose: () => void
}) {
  const { t } = useI18n()
  return (
    <Dialog open={settlement !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        {/* Remounted per settlement, so the reason starts empty each time. */}
        {settlement ? (
          <VoidForm key={settlement.id} settlement={settlement} onDone={onClose} />
        ) : (
          <DialogHeader>
            <DialogTitle>{t('accounting.settlement.voidDialog.title')}</DialogTitle>
          </DialogHeader>
        )}
      </DialogContent>
    </Dialog>
  )
}

function VoidForm({ settlement, onDone }: { settlement: Settlement; onDone: () => void }) {
  const { t, toastError } = useI18n()
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const error =
    submitted && reason.trim() === ''
      ? t('accounting.settlement.voidDialog.reasonRequired')
      : undefined

  const run = useMutation({
    mutationFn: () => voidSettlement(settlement.id, reason.trim()),
    onSuccess: () => {
      toast.success(t('accounting.settlement.toast.voided'))
      void queryClient.invalidateQueries({ queryKey: queryKeys.accounting.all })
      onDone()
    },
    onError: (err) => toastError(err, 'accounting.settlement.toast.voidFailed'),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setSubmitted(true)
    if (reason.trim() === '') return
    run.mutate()
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{t('accounting.settlement.voidDialog.title')}</DialogTitle>
        <DialogDescription>{t('accounting.settlement.voidDialog.description')}</DialogDescription>
      </DialogHeader>
      <Field data-invalid={Boolean(error) || undefined}>
        <FieldLabel htmlFor="void-reason">
          {t('accounting.settlement.voidDialog.reason')}
        </FieldLabel>
        <Textarea
          id="void-reason"
          dir="auto"
          maxLength={MAX_REASON}
          placeholder={t('accounting.settlement.voidDialog.reasonPlaceholder')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={Boolean(error) || undefined}
          autoFocus
        />
        <FieldError>{error}</FieldError>
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="destructive" disabled={run.isPending}>
          {t('accounting.settlement.voidDialog.confirm')}
        </Button>
      </DialogFooter>
    </form>
  )
}
