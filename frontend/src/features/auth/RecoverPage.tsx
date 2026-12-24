import { type FormEvent, useState } from 'react'
import { OWNER_EMAIL } from '@shared/auth'
import { Loader2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'

import { Field, FieldError, FieldGroup, FieldLabel, Form } from '@/components/forms'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { type FieldErrors, parseForm } from '@/lib/form'
import { toastApiError } from '@/services/toast'
import { useAuthStore } from '@/stores/authStore'

import { RecoveryCodePanel } from './components/RecoveryCodePanel'
import { PORTAL_HOME } from './guards'
import { recoverSchema, type RecoverValues } from './password.schema'

type FieldName = keyof RecoverValues

/** Forgotten password: the recovery code (from setup) sets a new password, once. */
export function RecoverPage() {
  useDocumentTitle('Reset password')
  const recoverPassword = useAuthStore((s) => s.recoverPassword)
  const navigate = useNavigate()
  const [values, setValues] = useState<RecoverValues>({
    email: OWNER_EMAIL,
    recoveryCode: '',
    newPassword: '',
    confirmPassword: '',
  })
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<FieldName>>({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [newCode, setNewCode] = useState<string | null>(null)

  function update(name: FieldName, value: string) {
    setValues((prev) => ({ ...prev, [name]: value }))
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(recoverSchema, values)
    if (!parsed.success) {
      setFieldErrors(parsed.fieldErrors)
      return
    }

    setFieldErrors({})
    setIsSubmitting(true)
    try {
      const { email, recoveryCode, newPassword } = parsed.data
      setNewCode(await recoverPassword({ email, recoveryCode, newPassword }))
    } catch (error) {
      toastApiError(error, 'Could not reset the password')
    } finally {
      setIsSubmitting(false)
    }
  }

  if (newCode) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background px-4">
        <RecoveryCodePanel
          title="Password changed"
          code={newCode}
          onContinue={() => navigate(PORTAL_HOME, { replace: true })}
        />
      </div>
    )
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-background px-4">
      <Form onSubmit={onSubmit} className="w-full max-w-sm gap-4" noValidate>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Reset password</h1>
          <p className="text-sm text-muted-foreground">
            Enter the recovery code you wrote down when the admin account was set up. It works once;
            you will get a new one.
          </p>
        </div>

        <FieldGroup>
          <Field data-invalid={Boolean(fieldErrors.email) || undefined}>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              dir="ltr"
              value={values.email}
              aria-invalid={Boolean(fieldErrors.email) || undefined}
              onChange={(e) => update('email', e.target.value)}
            />
            <FieldError>{fieldErrors.email}</FieldError>
          </Field>

          <Field data-invalid={Boolean(fieldErrors.recoveryCode) || undefined}>
            <FieldLabel htmlFor="recovery-code">Recovery code</FieldLabel>
            <Input
              id="recovery-code"
              autoComplete="off"
              spellCheck={false}
              placeholder="XXXX-XXXX-XXXX-XXXX"
              className="font-mono uppercase"
              dir="ltr"
              value={values.recoveryCode}
              aria-invalid={Boolean(fieldErrors.recoveryCode) || undefined}
              onChange={(e) => update('recoveryCode', e.target.value)}
            />
            <FieldError>{fieldErrors.recoveryCode}</FieldError>
          </Field>

          <Field data-invalid={Boolean(fieldErrors.newPassword) || undefined}>
            <FieldLabel htmlFor="new-password">New password</FieldLabel>
            <PasswordInput
              id="new-password"
              autoComplete="new-password"
              value={values.newPassword}
              aria-invalid={Boolean(fieldErrors.newPassword) || undefined}
              onChange={(e) => update('newPassword', e.target.value)}
            />
            <FieldError>{fieldErrors.newPassword}</FieldError>
          </Field>

          <Field data-invalid={Boolean(fieldErrors.confirmPassword) || undefined}>
            <FieldLabel htmlFor="confirm-password">Confirm new password</FieldLabel>
            <PasswordInput
              id="confirm-password"
              autoComplete="new-password"
              value={values.confirmPassword}
              aria-invalid={Boolean(fieldErrors.confirmPassword) || undefined}
              onChange={(e) => update('confirmPassword', e.target.value)}
            />
            <FieldError>{fieldErrors.confirmPassword}</FieldError>
          </Field>
        </FieldGroup>

        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="animate-spin" aria-hidden />
              Saving…
            </>
          ) : (
            'Set new password'
          )}
        </Button>

        <Link to="/login" className="text-center text-sm text-muted-foreground hover:underline">
          Back to sign in
        </Link>
      </Form>
    </div>
  )
}
