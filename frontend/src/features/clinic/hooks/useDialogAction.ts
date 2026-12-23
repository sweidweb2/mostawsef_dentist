import { useEffect, useState } from 'react'

import { type MessageKey, useI18n } from '@/i18n'

/**
 * Runs a dialog's save / delete: busy while it runs, closes on success, and on failure shows the
 * error toast and stays open. `resetKey` (the dialog's state) clears the busy flag on reopen.
 */
export function useDialogAction(onClose: () => void, resetKey: unknown) {
  const { toastError } = useI18n()
  const [isBusy, setIsBusy] = useState(false)

  useEffect(() => {
    setIsBusy(false)
  }, [resetKey])

  async function run(action: () => Promise<unknown>, failure: MessageKey) {
    setIsBusy(true)
    try {
      await action()
      onClose()
    } catch (error) {
      toastError(error, failure)
      setIsBusy(false)
    }
  }

  return { isBusy, run }
}
