import { randomBytes } from 'node:crypto'

/** How long a download link stays valid. */
export const DOWNLOAD_LINK_TTL_MS = 60_000

export type DownloadLinks = {
  /** A new single-use token for the backup, and when it expires (epoch ms). */
  issue: (backupId: string) => { token: string; expiresAt: number }
  /** Spends the token: true when it was issued for this backup and hasn't expired. */
  redeem: (backupId: string, token: string) => boolean
}

/** Single-use download links: token → backup id + expiry (memory only: one process). */
export function createDownloadLinks(now: () => Date): DownloadLinks {
  const links = new Map<string, { id: string; expiresAt: number }>()
  return {
    issue(backupId) {
      const at = now().getTime()
      for (const [token, link] of links) {
        if (link.expiresAt <= at) links.delete(token)
      }
      const token = randomBytes(24).toString('hex')
      const expiresAt = at + DOWNLOAD_LINK_TTL_MS
      links.set(token, { id: backupId, expiresAt })
      return { token, expiresAt }
    },
    redeem(backupId, token) {
      const link = links.get(token)
      links.delete(token)
      return Boolean(link && link.id === backupId && link.expiresAt > now().getTime())
    },
  }
}
