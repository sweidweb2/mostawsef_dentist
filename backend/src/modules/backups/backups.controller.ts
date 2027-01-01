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
  DownloadTokenQuery,
  ListBackupsQuery,
  ResetDataBody,
} from './backups.schema.js'
import type { BackupDownload, BackupsService } from './backups.service.js'

/** Streams a backup file as an attachment (never buffered in memory). */
async function sendFile(res: Response, file: BackupDownload, backupId: string): Promise<void> {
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
    getLogger().warn({ err: describeError(error), backupId }, 'backup download aborted')
  }
}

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
    async resetData(req: Req<{ body: ResetDataBody }>, res: Response) {
      res.status(200).json(await service.resetData(req.user?.id ?? null, req.body))
    },
    async runAutomatic(req: Req<{ body: AutoBackupBody }>, res: Response) {
      res.status(200).json(await service.runAutomatic(req.body.trigger, { force: req.body.force }))
    },
    async getSettings(_req: Req, res: Response) {
      res.status(200).json(await service.getSettings())
    },
    async updateSettings(req: Req<{ body: BackupSettingsBody }>, res: Response) {
      res.status(200).json(await service.updateSettings(req.body))
    },
    async download(req: Req<{ params: BackupIdParams }>, res: Response) {
      await sendFile(res, await service.openDownload(req.params.id), req.params.id)
    },
    async createDownloadLink(req: Req<{ params: BackupIdParams }>, res: Response) {
      res.status(201).json(await service.createDownloadLink(req.params.id))
    },
    async downloadByToken(
      req: Req<{ params: BackupIdParams; query: DownloadTokenQuery }>,
      res: Response,
    ) {
      const file = await service.openDownloadByToken(req.params.id, req.query.token)
      await sendFile(res, file, req.params.id)
    },
    async remove(req: Req<{ params: BackupIdParams }>, res: Response) {
      res.status(200).json(await service.remove(req.params.id))
    },
  }
}

export type BackupsController = ReturnType<typeof createBackupsController>
