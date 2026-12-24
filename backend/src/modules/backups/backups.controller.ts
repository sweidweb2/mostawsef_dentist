import { pipeline } from 'node:stream/promises'
import type { Response } from 'express'

import { describeError } from '../../errors/error-sanitize.js'
import { getLogger } from '../../logging/index.js'
import type { Req } from '../../middleware/validate.js'
import type {
  AutoBackupBody,
  BackupIdParams,
  BackupSettingsBody,
  CreateBackupBody,
  ListBackupsQuery,
} from './backups.schema.js'
import type { BackupsService } from './backups.service.js'

/** HTTP in/out only. Express 5 forwards rejected promises to the error middleware. */
export function createBackupsController(service: BackupsService) {
  return {
    async list(req: Req<{ query: ListBackupsQuery }>, res: Response) {
      res.status(200).json(await service.list(req.query))
    },
    async stats(_req: Req, res: Response) {
      res.status(200).json(await service.stats())
    },
    async create(req: Req<{ body: CreateBackupBody }>, res: Response) {
      res.status(201).json(await service.create(req.body.format, req.user?.id ?? null))
    },
    async rerun(req: Req<{ params: BackupIdParams }>, res: Response) {
      res.status(201).json(await service.rerun(req.params.id, req.user?.id ?? null))
    },
    async restore(req: Req<{ params: BackupIdParams }>, res: Response) {
      res.status(200).json(await service.restore(req.params.id, req.user?.id ?? null))
    },
    async runAutomatic(req: Req<{ body: AutoBackupBody }>, res: Response) {
      res.status(200).json(await service.runAutomatic(req.body.trigger))
    },
    async getSettings(_req: Req, res: Response) {
      res.status(200).json(await service.getSettings())
    },
    async updateSettings(req: Req<{ body: BackupSettingsBody }>, res: Response) {
      res.status(200).json(await service.updateSettings(req.body))
    },
    async download(req: Req<{ params: BackupIdParams }>, res: Response) {
      const file = await service.openDownload(req.params.id)
      res.status(200)
      res.attachment(file.fileName)
      res.type(file.contentType)
      res.setHeader('Content-Length', String(file.size))
      res.setHeader('Cache-Control', 'no-store')
      try {
        await pipeline(file.stream, res)
      } catch (error) {
        if (!res.headersSent) throw error
        // The download started, so no error body can follow: the client went away or the
        // read failed mid-way. The connection is already closed by `pipeline`.
        getLogger().warn(
          { err: describeError(error), backupId: req.params.id },
          'backup download aborted',
        )
      }
    },
    async remove(req: Req<{ params: BackupIdParams }>, res: Response) {
      await service.remove(req.params.id)
      res.status(204).end()
    },
  }
}

export type BackupsController = ReturnType<typeof createBackupsController>
