import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import type { Backup } from '@/services/backups'

type DeleteBackupDialogProps = {
  backup: Backup | null
  isPending: boolean
  onClose: () => void
  onConfirm: (backup: Backup) => void
}

export function DeleteBackupDialog({
  backup,
  isPending,
  onClose,
  onConfirm,
}: DeleteBackupDialogProps) {
  return (
    <AlertDialog open={backup !== null} onOpenChange={(open) => !open && !isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this backup?</AlertDialogTitle>
          <AlertDialogDescription>
            The record and its file
            {backup ? (
              <>
                {' '}
                <span className="font-mono break-all">{backup.fileName}</span>
              </>
            ) : null}{' '}
            are removed from this computer. Copies you downloaded are not affected.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {backup?.status === 'SUCCEEDED' && !backup.fileAvailable ? (
          <p className="text-sm text-action-warning">
            Its folder can't be reached right now ({backup.directory}): only the record is deleted,
            the file stays there.
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={isPending || !backup}
            onClick={() => backup && onConfirm(backup)}
          >
            Delete backup
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
