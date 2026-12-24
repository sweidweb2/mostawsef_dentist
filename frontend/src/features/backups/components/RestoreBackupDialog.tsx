import { useEffect, useId, useState } from 'react'
import { LoaderCircle } from 'lucide-react'

import { formatDateTime } from '@/components/data-table'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Backup } from '@/services/backups'

/** Typed to confirm: a restore replaces every clinic record. */
export const RESTORE_CONFIRM_WORD = 'RESTORE'

type RestoreBackupDialogProps = {
  backup: Backup | null
  isPending: boolean
  onClose: () => void
  onConfirm: (backup: Backup) => void
}

export function RestoreBackupDialog({
  backup,
  isPending,
  onClose,
  onConfirm,
}: RestoreBackupDialogProps) {
  const [typed, setTyped] = useState('')
  const inputId = useId()

  useEffect(() => setTyped(''), [backup])

  const confirmed = typed.trim().toUpperCase() === RESTORE_CONFIRM_WORD

  return (
    <AlertDialog open={backup !== null} onOpenChange={(open) => !open && !isPending && onClose()}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>Restore this backup?</AlertDialogTitle>
          <AlertDialogDescription>
            All clinic data (patients, appointments, works, payments, doctors, price list) is
            replaced by the data of{' '}
            <span className="font-medium text-foreground">
              {backup ? formatDateTime(backup.startedAt) : ''}
            </span>
            . Changes made since then are removed. Sign-in accounts, logs and the backup history
            stay as they are.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p className="text-sm text-muted-foreground">
          A safety backup of the current data is taken first, so this can be undone by restoring it.
        </p>
        <div className="flex flex-col gap-2">
          <Label htmlFor={inputId}>Type {RESTORE_CONFIRM_WORD} to confirm</Label>
          <Input
            id={inputId}
            value={typed}
            autoComplete="off"
            disabled={isPending}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={!confirmed || isPending || !backup}
            onClick={() => backup && onConfirm(backup)}
          >
            {isPending ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
            {isPending ? 'Restoring…' : 'Restore backup'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
