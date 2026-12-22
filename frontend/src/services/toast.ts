import { toast } from 'sonner'

import { ApiError } from '@/services/api'

type ToastApiErrorOptions = {
  /**
   * Show `fallback` as the title and the server's message as the detail. Used by translated
   * screens: the title is in the screen's language, the server's message stays as it came.
   */
  headline?: boolean
}

/** Non-blocking toast for API / mutation failures. */
export function toastApiError(
  error: unknown,
  fallback = 'Something went wrong',
  options: ToastApiErrorOptions = {},
) {
  const detail =
    error instanceof ApiError ? error.message : error instanceof Error ? error.message : undefined
  if (options.headline) {
    toast.error(fallback, detail ? { description: detail } : undefined)
    return
  }
  toast.error(detail ?? fallback)
}
