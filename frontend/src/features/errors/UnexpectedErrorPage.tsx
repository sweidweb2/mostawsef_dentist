import { useEffect } from 'react'
import { isRouteErrorResponse, Link, useRouteError } from 'react-router-dom'

import { ErrorPageShell } from '@/components/errors/ErrorPageShell'
import { Button, buttonVariants } from '@/components/ui/button'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { cn } from '@/lib/utils'
import { reportClientError } from '@/services/errorReporter'

type UnexpectedErrorPageProps = {
  onReset?: () => void
}

export function UnexpectedErrorPage({ onReset }: UnexpectedErrorPageProps) {
  useDocumentTitle('Something went wrong')
  const error = useRouteError()

  // A screen crashed (render or loader error): report it once. Route responses (404) are not crashes.
  useEffect(() => {
    if (error !== undefined && !isRouteErrorResponse(error)) reportClientError(error, 'render')
  }, [error])

  return (
    <ErrorPageShell
      code="500"
      title="Something went wrong"
      description="An unexpected error stopped this screen. You can try again or return home."
      actions={
        <>
          {onReset ? (
            <Button type="button" onClick={onReset}>
              Try again
            </Button>
          ) : null}
          <Link to="/" className={cn(buttonVariants({ variant: 'outline' }))} onClick={onReset}>
            Back home
          </Link>
        </>
      }
    />
  )
}
