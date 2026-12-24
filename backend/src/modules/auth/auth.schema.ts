import { z } from 'zod'

import { PASSWORD_MIN_LENGTH, type Role, ROLES } from '../../../../shared/src/auth.js'

export const roleSchema = z.enum(ROLES)

export type RoleName = Role

export const registerBodySchema = z.object({
  email: z
    .string()
    .email()
    .transform((value) => value.trim().toLowerCase()),
  password: z.string().min(8).max(128),
  firstName: z.string().min(1).max(80).optional(),
  lastName: z.string().min(1).max(80).optional(),
})

export const loginBodySchema = z.object({
  email: z
    .string()
    .email()
    .transform((value) => value.trim().toLowerCase()),
  password: z.string().min(1).max(128),
})

/** A new password (setup, change, recovery). */
const newPasswordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(128)

export const setupBodySchema = z.object({ password: newPasswordSchema })

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: newPasswordSchema,
})

export const recoverBodySchema = z.object({
  email: z
    .string()
    .email()
    .transform((value) => value.trim().toLowerCase()),
  recoveryCode: z.string().trim().min(1).max(64),
  newPassword: newPasswordSchema,
})

export type RegisterBody = z.infer<typeof registerBodySchema>
export type LoginBody = z.infer<typeof loginBodySchema>
export type SetupBody = z.infer<typeof setupBodySchema>
export type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>
export type RecoverBody = z.infer<typeof recoverBodySchema>
