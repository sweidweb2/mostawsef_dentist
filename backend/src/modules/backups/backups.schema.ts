import { z } from 'zod'

import { idParamsSchema } from '../_shared/fields.schema.js'
import { paginationQuerySchema } from '../_shared/pagination.schema.js'
import { BACKUP_FORMATS, BACKUP_STATUSES } from './backups.types.js'

export const listBackupsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(BACKUP_STATUSES).optional(),
  format: z.enum(BACKUP_FORMATS).optional(),
})

export const createBackupBodySchema = z.strictObject({ format: z.enum(BACKUP_FORMATS) })

export const backupIdParamsSchema = idParamsSchema

export type ListBackupsQuery = z.infer<typeof listBackupsQuerySchema>
export type CreateBackupBody = z.infer<typeof createBackupBodySchema>
export type BackupIdParams = z.infer<typeof backupIdParamsSchema>
