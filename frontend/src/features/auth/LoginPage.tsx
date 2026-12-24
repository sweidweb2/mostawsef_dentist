import { type FormEvent, useEffect, useState } from 'react'
import { Loader2, Stethoscope } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { Field, FieldError, FieldGroup, FieldLabel, Form } from '@/components/forms'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { CLINIC_HOME } from '@/features/clinic/paths'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { APP_NAME } from '@/lib/appConfig'
import { type FieldErrors, parseForm } from '@/lib/form'
import { getSetupStatus } from '@/services/auth'
import { toastApiError } from '@/services/toast'
import { useAuthStore } from '@/stores/authStore'

import { safeNextPath } from './guards'
import type { LoginValues } from './login.schema'

/** Zod stays out of the entry chunk: the schema loads after first paint (and on submit). */
const loadLoginSchema = () => import('./login.schema').then((m) => m.loginSchema)

export function LoginPage() {
  useDocumentTitle('Sign in')
  const login = useAuthStore((s) => s.login)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [values, setValues] = useState<LoginValues>({
    email: '',
    password: '',
  })
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<keyof LoginValues>>({})
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    void loadLoginSchema()
  }, [])

  // First launch: no admin account yet → its owner chooses the password first.
  useEffect(() => {
    let isCurrent = true
    getSetupStatus()
      .then((status) => {
        if (isCurrent && status.needsSetup) navigate('/setup', { replace: true })
      })
      .catch((error: unknown) => {
        // Server unreachable: stay on sign-in, whose own submit reports the problem.
        console.warn('setup status check failed', error)
      })
    return () => {
      isCurrent = false
    }
  }, [navigate])

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(await loadLoginSchema(), values)
    if (!parsed.success) {
      setFieldErrors(parsed.fieldErrors)
      return
    }

    setFieldErrors({})
    setIsSubmitting(true)
    try {
      await login(parsed.data.email, parsed.data.password)
      toast.success('Signed in')
      navigate(safeNextPath(searchParams.get('next')), { replace: true })
    } catch (error) {
      toastApiError(error, 'Could not sign in')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-background px-4">
      <Form onSubmit={onSubmit} className="w-full max-w-sm gap-4" noValidate>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
          <p className="text-sm text-muted-foreground">Use your {APP_NAME} account.</p>
        </div>

        <FieldGroup>
          <Field data-invalid={Boolean(fieldErrors.email) || undefined}>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              value={values.email}
              aria-invalid={Boolean(fieldErrors.email) || undefined}
              onChange={(e) => setValues((prev) => ({ ...prev, email: e.target.value }))}
            />
            <FieldError>{fieldErrors.email}</FieldError>
          </Field>

          <Field data-invalid={Boolean(fieldErrors.password) || undefined}>
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <PasswordInput
              id="password"
              autoComplete="current-password"
              value={values.password}
              aria-invalid={Boolean(fieldErrors.password) || undefined}
              onChange={(e) => setValues((prev) => ({ ...prev, password: e.target.value }))}
            />
            <FieldError>{fieldErrors.password}</FieldError>
            <Link to="/recover" className="w-fit text-xs text-muted-foreground hover:underline">
              Forgot password?
            </Link>
          </Field>
        </FieldGroup>

        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="animate-spin" aria-hidden />
              Signing in…
            </>
          ) : (
            'Sign in'
          )}
        </Button>

        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="h-px flex-1 bg-border" />
          or
          <span className="h-px flex-1 bg-border" />
        </div>

        <Link
          to={CLINIC_HOME}
          className={buttonVariants({ variant: 'outline', className: 'w-full' })}
        >
          <Stethoscope aria-hidden />
          Enter clinic
        </Link>
      </Form>
    </div>
  )
}
