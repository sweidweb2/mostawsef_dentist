import { PASSWORD_MIN_LENGTH } from '@shared/auth'
import { z } from 'zod'

const newPassword = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(128, 'Use at most 128 characters')

/** The two "new password" fields must match (the error shows under the confirmation). */
function confirmed<T extends { newPassword: string; confirmPassword: string }>(values: T) {
  return values.newPassword === values.confirmPassword
}
const mismatch = { message: 'The passwords do not match', path: ['confirmPassword'] }

export const setupSchema = z
  .object({ newPassword, confirmPassword: z.string() })
  .refine(confirmed, mismatch)

export const recoverSchema = z
  .object({
    email: z.string().trim().min(1, 'Email is required').email('Enter a valid email'),
    recoveryCode: z.string().trim().min(1, 'Enter the recovery code').max(64),
    newPassword,
    confirmPassword: z.string(),
  })
  .refine(confirmed, mismatch)

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(128),
    newPassword,
    confirmPassword: z.string(),
  })
  .refine(confirmed, mismatch)

export type SetupValues = z.infer<typeof setupSchema>
export type RecoverValues = z.infer<typeof recoverSchema>
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>
