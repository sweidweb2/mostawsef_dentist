import path from 'node:path'
import { z } from 'zod'

import { idParamsSchema } from '../_shared/fields.schema.js'
import { paginationQuerySchema } from '../_shared/pagination.schema.js'
import {
  AUTO_BACKUP_TRIGGERS,
  BACKUP_FORMATS,
  BACKUP_STATUSES,
  BACKUP_TRIGGERS,
  type BackupSettingsInput,
  KEEP_AUTOMATIC_MAX,
  KEEP_AUTOMATIC_MIN,
} from './backups.types.js'

export const listBackupsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(BACKUP_STATUSES).optional(),
  format: z.enum(BACKUP_FORMATS).optional(),
  trigger: z.enum(BACKUP_TRIGGERS).optional(),
})

export const createBackupBodySchema = z.strictObject({ format: z.enum(BACKUP_FORMATS) })

export const backupIdParamsSchema = idParamsSchema

/** A restore replaces the clinic's data: the caller must say so explicitly. */
export const restoreBackupBodySchema = z.strictObject({ confirm: z.literal(true) })

/** Resetting the data: the admin's password again (a stolen open session is not enough). */
export const resetDataBodySchema = z.strictObject({
  password: z.string().min(1).max(128),
  keepPriceList: z.boolean(),
})

/** Sent by the desktop shell (when the app closes) or the jobs. */
export const autoBackupBodySchema = z.strictObject({
  trigger: z.enum(AUTO_BACKUP_TRIGGERS),
  /** Back up even when nothing changed (the desktop sends it when an update is about to install). */
  force: z.boolean().optional(),
})

/** `GET /backups/:id/file?token=` — the single-use download link. */
export const downloadTokenQuerySchema = z.object({ token: z.string().trim().min(1).max(128) })

/** Windows' classic path limit. */
const MAX_PATH_LENGTH = 260

/** An absolute folder (`D:\Backups`, `\\nas\share\clinic`); blank = none. */
const folderSchema = z
  .string()
  .trim()
  .max(MAX_PATH_LENGTH, { message: 'Folder path is too long' })
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  .refine((value) => !/[\u0000-\u001f]/.test(value), { message: 'Folder path is invalid' })
  .refine((value) => value === '' || path.isAbsolute(value), {
    message: 'Enter a full folder path, e.g. D:\\Backups',
  })
  .nullable()
  .transform((value) => (value ? path.normalize(value) : null))

export const backupSettingsBodySchema = z.strictObject({
  folder: folderSchema,
  fallbackFolder: folderSchema,
  autoEnabled: z.boolean(),
  keepAutomatic: z.number().int().min(KEEP_AUTOMATIC_MIN).max(KEEP_AUTOMATIC_MAX),
  autoFormat: z.enum(BACKUP_FORMATS),
})

export const DEFAULT_BACKUP_SETTINGS: BackupSettingsInput = {
  folder: null,
  fallbackFolder: null,
  autoEnabled: true,
  keepAutomatic: 30,
  autoFormat: 'DUMP',
}

/** The stored row, re-validated; anything missing or damaged falls back to the default. */
export function parseStoredSettings(value: unknown): BackupSettingsInput {
  const stored = (typeof value === 'object' && value !== null ? value : {}) as Record<
    string,
    unknown
  >
  const merged = { ...DEFAULT_BACKUP_SETTINGS, ...stored }
  const parsed = backupSettingsBodySchema.safeParse(merged)
  return parsed.success ? parsed.data : DEFAULT_BACKUP_SETTINGS
}

export type ListBackupsQuery = z.infer<typeof listBackupsQuerySchema>
export type CreateBackupBody = z.infer<typeof createBackupBodySchema>
export type BackupIdParams = z.infer<typeof backupIdParamsSchema>
export type AutoBackupBody = z.infer<typeof autoBackupBodySchema>
export type BackupSettingsBody = z.infer<typeof backupSettingsBodySchema>
export type DownloadTokenQuery = z.infer<typeof downloadTokenQuerySchema>
export type ResetDataBody = z.infer<typeof resetDataBodySchema>
