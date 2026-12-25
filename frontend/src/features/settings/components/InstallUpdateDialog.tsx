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

type InstallUpdateDialogProps = {
  /** The downloaded version to install; null: closed. */
  version: string | null
  isPending: boolean
  onClose: () => void
  onConfirm: () => void
}

export function InstallUpdateDialog({
  version,
  isPending,
  onClose,
  onConfirm,
}: InstallUpdateDialogProps) {
  return (
    <AlertDialog open={version !== null} onOpenChange={(open) => !open && !isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Install version {version} now?</AlertDialogTitle>
          <AlertDialogDescription>
            The app closes, installs the new version and opens again by itself, usually within a
            minute. Anyone using the app on this computer is interrupted, so make sure nobody is in
            the middle of typing. The clinic data is kept.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={isPending} onClick={onConfirm}>
            Install and restart
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
