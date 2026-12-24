import { type FormEvent, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { Field, FieldError, FieldGroup, FieldLabel, Form } from '@/components/forms'
import { PageContainer, PageHeader } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { PasswordInput } from '@/components/ui/password-input'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { type FieldErrors, parseForm } from '@/lib/form'
import { toastApiError } from '@/services/toast'
import { useAuthStore } from '@/stores/authStore'

import { changePasswordSchema, type ChangePasswordValues } from './password.schema'

type FieldName = keyof ChangePasswordValues

const EMPTY: ChangePasswordValues = { currentPassword: '', newPassword: '', confirmPassword: '' }

const FIELDS: ReadonlyArray<{ name: FieldName; label: string; autoComplete: string }> = [
  { name: 'currentPassword', label: 'Current password', autoComplete: 'current-password' },
  { name: 'newPassword', label: 'New password', autoComplete: 'new-password' },
  { name: 'confirmPassword', label: 'Confirm new password', autoComplete: 'new-password' },
]

/** Portal → account menu → Change password. The recovery code stays the same. */
export function ChangePasswordPage() {
  useDocumentTitle('Change password')
  const changePassword = useAuthStore((s) => s.changePassword)
  const [values, setValues] = useState<ChangePasswordValues>(EMPTY)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<FieldName>>({})
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(changePasswordSchema, values)
    if (!parsed.success) {
      setFieldErrors(parsed.fieldErrors)
      return
    }

    setFieldErrors({})
    setIsSubmitting(true)
    try {
      const { currentPassword, newPassword } = parsed.data
      await changePassword({ currentPassword, newPassword })
      setValues(EMPTY)
      toast.success('Password changed')
    } catch (error) {
      toastApiError(error, 'Could not change the password')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <PageContainer>
      <PageHeader title="Change password" />
      <Form onSubmit={onSubmit} className="max-w-sm gap-4" noValidate>
        <FieldGroup>
          {FIELDS.map(({ name, label, autoComplete }) => (
            <Field key={name} data-invalid={Boolean(fieldErrors[name]) || undefined}>
              <FieldLabel htmlFor={name}>{label}</FieldLabel>
              <PasswordInput
                id={name}
                autoComplete={autoComplete}
                value={values[name]}
                aria-invalid={Boolean(fieldErrors[name]) || undefined}
                onChange={(e) => setValues((prev) => ({ ...prev, [name]: e.target.value }))}
              />
              <FieldError>{fieldErrors[name]}</FieldError>
            </Field>
          ))}
        </FieldGroup>

        <Button type="submit" className="w-fit" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="animate-spin" aria-hidden />
              Saving…
            </>
          ) : (
            'Change password'
          )}
        </Button>
      </Form>
    </PageContainer>
  )
}
