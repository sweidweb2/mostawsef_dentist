import { type FormEvent, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

import { Field, FieldError, FieldGroup, FieldLabel, Form } from '@/components/forms'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { APP_NAME } from '@/lib/appConfig'
import { type FieldErrors, parseForm } from '@/lib/form'
import { getSetupStatus } from '@/services/auth'
import { toastApiError } from '@/services/toast'
import { useAuthStore } from '@/stores/authStore'

import { RecoveryCodePanel } from './components/RecoveryCodePanel'
import { PORTAL_HOME } from './guards'
import { setupSchema, type SetupValues } from './password.schema'

type Status = { state: 'loading' } | { state: 'ready'; email: string } | { state: 'error' }

/**
 * First launch: the admin account (fixed email) exists only once its owner chooses a password
 * here. Afterwards this page sends everyone to sign-in.
 */
export function SetupPage() {
  useDocumentTitle('Set admin password')
  const setupOwner = useAuthStore((s) => s.setupOwner)
  const navigate = useNavigate()
  const [status, setStatus] = useState<Status>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [values, setValues] = useState<SetupValues>({ newPassword: '', confirmPassword: '' })
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<keyof SetupValues>>({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null)

  useEffect(() => {
    let isCurrent = true
    getSetupStatus()
      .then((result) => {
        if (!isCurrent) return
        if (result.needsSetup) setStatus({ state: 'ready', email: result.email })
        else navigate('/login', { replace: true })
      })
      .catch(() => {
        if (isCurrent) setStatus({ state: 'error' })
      })
    return () => {
      isCurrent = false
    }
  }, [attempt, navigate])

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(setupSchema, values)
    if (!parsed.success) {
      setFieldErrors(parsed.fieldErrors)
      return
    }

    setFieldErrors({})
    setIsSubmitting(true)
    try {
      setRecoveryCode(await setupOwner(parsed.data.newPassword))
    } catch (error) {
      toastApiError(error, 'Could not create the admin account')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-background px-4">
      {recoveryCode ? (
        <RecoveryCodePanel
          title="Admin account ready"
          code={recoveryCode}
          onContinue={() => navigate(PORTAL_HOME, { replace: true })}
        />
      ) : status.state === 'loading' ? (
        <Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Loading" />
      ) : status.state === 'error' ? (
        <div className="space-y-3 text-center">
          <p className="text-sm text-muted-foreground">Could not reach the app's server.</p>
          <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : (
        <Form onSubmit={onSubmit} className="w-full max-w-sm gap-4" noValidate>
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Set admin password</h1>
            <p className="text-sm text-muted-foreground">
              Welcome to {APP_NAME}. Choose the password of the admin account. You will sign in with
              it from now on.
            </p>
          </div>

          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <Input id="email" type="email" value={status.email} readOnly dir="ltr" />
            </Field>

            <Field data-invalid={Boolean(fieldErrors.newPassword) || undefined}>
              <FieldLabel htmlFor="new-password">Password</FieldLabel>
              <PasswordInput
                id="new-password"
                autoComplete="new-password"
                value={values.newPassword}
                aria-invalid={Boolean(fieldErrors.newPassword) || undefined}
                onChange={(e) => setValues((prev) => ({ ...prev, newPassword: e.target.value }))}
              />
              <FieldError>{fieldErrors.newPassword}</FieldError>
            </Field>

            <Field data-invalid={Boolean(fieldErrors.confirmPassword) || undefined}>
              <FieldLabel htmlFor="confirm-password">Confirm password</FieldLabel>
              <PasswordInput
                id="confirm-password"
                autoComplete="new-password"
                value={values.confirmPassword}
                aria-invalid={Boolean(fieldErrors.confirmPassword) || undefined}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, confirmPassword: e.target.value }))
                }
              />
              <FieldError>{fieldErrors.confirmPassword}</FieldError>
            </Field>
          </FieldGroup>

          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="animate-spin" aria-hidden />
                Creating…
              </>
            ) : (
              'Create admin account'
            )}
          </Button>
        </Form>
      )}
    </div>
  )
}
