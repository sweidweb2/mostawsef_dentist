import { type FormEvent, useEffect, useState } from 'react'
import { DatabaseBackup, LoaderCircle } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from '@/components/ui/field'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { BACKUP_FORMATS, type BackupFormat } from '@/services/backups'

import { FORMAT_INFO } from '../backupLabels'

type NewBackupDialogProps = {
  open: boolean
  isPending: boolean
  onClose: () => void
  onCreate: (format: BackupFormat) => void
}

/** Pick the file format, then take the backup. Every format holds every table. */
export function NewBackupDialog({ open, isPending, onClose, onCreate }: NewBackupDialogProps) {
  const [format, setFormat] = useState<BackupFormat>('DUMP')

  useEffect(() => {
    if (open) setFormat('DUMP')
  }, [open])

  function submit(event: FormEvent) {
    event.preventDefault()
    onCreate(format)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New backup</DialogTitle>
          <DialogDescription>
            A full copy of the database — every table, taken at one instant. Choose the file format.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="flex flex-col gap-4">
          <RadioGroup
            aria-label="Backup format"
            value={format}
            onValueChange={(value) => setFormat(value as BackupFormat)}
            disabled={isPending}
          >
            {BACKUP_FORMATS.map((value) => {
              const info = FORMAT_INFO[value]
              const id = `backup-format-${value.toLowerCase()}`
              return (
                <FieldLabel key={value} htmlFor={id}>
                  <Field orientation="horizontal">
                    <FieldContent>
                      <FieldTitle>
                        {info.label}
                        <span className="font-mono text-xs text-muted-foreground">
                          {info.extension}
                        </span>
                      </FieldTitle>
                      <FieldDescription>{info.description}</FieldDescription>
                    </FieldContent>
                    <RadioGroupItem id={id} value={value} />
                  </Field>
                </FieldLabel>
              )
            })}
          </RadioGroup>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? (
                <LoaderCircle aria-hidden className="animate-spin" />
              ) : (
                <DatabaseBackup aria-hidden />
              )}
              {isPending ? 'Backing up…' : 'Create backup'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
