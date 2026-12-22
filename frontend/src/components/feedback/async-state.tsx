import { AlertCircle, Loader2 } from 'lucide-react'
import type { ReactNode } from 'react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { type Translate, useI18n } from '@/i18n'
import { ApiError } from '@/services/api'

type AsyncStateProps = {
  isLoading?: boolean
  error?: unknown
  onRetry?: () => void
  loadingFallback?: ReactNode
  children: ReactNode
}

function errorMessage(error: unknown, t: Translate): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error) return error.message
  return t('common.somethingWentWrong')
}

/**
 * Per-feature inline loading / error — not a global app spinner.
 */
export function AsyncState({
  isLoading,
  error,
  onRetry,
  loadingFallback,
  children,
}: AsyncStateProps) {
  const { t } = useI18n()
  if (isLoading) {
    return (
      <>
        {loadingFallback ?? (
          <div
            className="flex flex-col gap-3"
            role="status"
            aria-busy="true"
            aria-label={t('common.loading')}
          >
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-24 w-full" />
          </div>
        )}
      </>
    )
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>{t('feedback.couldNotLoad')}</AlertTitle>
        <AlertDescription className="flex flex-col gap-3">
          <span>{errorMessage(error, t)}</span>
          {onRetry ? (
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              {t('common.tryAgain')}
            </Button>
          ) : null}
        </AlertDescription>
      </Alert>
    )
  }

  return <>{children}</>
}

export function InlineSpinner({ label }: { label?: string }) {
  const { t } = useI18n()
  return (
    <div
      className="flex items-center gap-2 text-sm text-muted-foreground"
      role="status"
      aria-busy="true"
    >
      <Loader2 className="size-4 animate-spin" aria-hidden />
      <span>{label ?? t('common.loading')}</span>
    </div>
  )
}
