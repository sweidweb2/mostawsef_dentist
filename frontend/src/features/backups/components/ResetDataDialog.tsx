import { type FormEvent, useEffect, useId, useState } from 'react'
import { LoaderCircle } from 'lucide-react'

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
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PasswordInput } from '@/components/ui/password-input'
import type { ResetDataInput } from '@/services/backups'

/** Typed to confirm: a reset deletes every clinic record. */
export const RESET_CONFIRM_WORD = 'RESET'

type ResetDataDialogProps = {
  open: boolean
  isPending: boolean
  onClose: () => void
  onConfirm: (input: ResetDataInput) => void
}

export function ResetDataDialog({ open, isPending, onClose, onConfirm }: ResetDataDialogProps) {
  const [password, setPassword] = useState('')
  const [keepPriceList, setKeepPriceList] = useState(true)
  const [typed, setTyped] = useState('')
  const passwordId = useId()
  const confirmId = useId()
  const keepId = useId()

  useEffect(() => {
    if (!open) return
    setPassword('')
    setKeepPriceList(true)
    setTyped('')
  }, [open])

  const canSubmit =
    typed.trim().toUpperCase() === RESET_CONFIRM_WORD && password.length > 0 && !isPending

  function submit(event: FormEvent) {
    event.preventDefault()
    if (canSubmit) onConfirm({ password, keepPriceList })
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && !isPending && onClose()}>
      <AlertDialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <AlertDialogHeader>
            <AlertDialogTitle>Reset all data?</AlertDialogTitle>
            <AlertDialogDescription>
              Deletes every patient, appointment, work, payment, settlement, visit and doctor, the
              activity and error logs, and every other sign-in account. Only your own account, the
              backups and the settings are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <p className="text-sm text-muted-foreground">
            A safety backup of the current data is taken first: restoring it brings the clinic data
            back (not the deleted accounts or logs).
          </p>

          <Field orientation="horizontal">
            <Checkbox
              id={keepId}
              checked={keepPriceList}
              disabled={isPending}
              onCheckedChange={(checked) => setKeepPriceList(checked === true)}
            />
            <FieldLabel htmlFor={keepId} className="font-normal">
              Keep the price list (work categories)
            </FieldLabel>
          </Field>

          <div className="flex flex-col gap-2">
            <Label htmlFor={passwordId}>Your password</Label>
            <PasswordInput
              id={passwordId}
              value={password}
              autoComplete="current-password"
              disabled={isPending}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={confirmId}>Type {RESET_CONFIRM_WORD} to confirm</Label>
            <Input
              id={confirmId}
              value={typed}
              autoComplete="off"
              disabled={isPending}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel type="button" disabled={isPending}>
              Cancel
            </AlertDialogCancel>
            <Button type="submit" variant="destructive" disabled={!canSubmit}>
              {isPending ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
              {isPending ? 'Resetting…' : 'Reset all data'}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  )
}
