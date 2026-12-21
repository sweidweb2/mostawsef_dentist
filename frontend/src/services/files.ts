import { optimizeIfImage } from '@/lib/optimizeImage'

import { apiRequest } from './api'

/** Mirror of backend `FileEntityType` — extend together. */
export type FileEntityType = 'USER'

export type PresignFileResponse = {
  fileId: string
  key: string
  uploadUrl: string
  headers: { 'Content-Type': string }
}

export type CompleteFileResponse = {
  id: string
  key: string
  mime: string
  size: number | null
  status: string
  originalName: string
}

export type DownloadUrlResponse = {
  downloadUrl: string
  mime: string
  originalName: string
}

export function presignFile(
  accessToken: string,
  input: {
    entityType: FileEntityType
    entityId: string
    mime: string
    size: number
    originalName: string
  },
) {
  return apiRequest<PresignFileResponse>('/files/presign', {
    method: 'POST',
    accessToken,
    body: JSON.stringify(input),
  })
}

export function completeFile(accessToken: string, fileId: string) {
  return apiRequest<CompleteFileResponse>(`/files/${fileId}/complete`, {
    method: 'POST',
    accessToken,
  })
}

export function getDownloadUrl(accessToken: string, fileId: string) {
  return apiRequest<DownloadUrlResponse>(`/files/${fileId}/download-url`, {
    method: 'GET',
    accessToken,
  })
}

export function deleteFile(accessToken: string, fileId: string) {
  return apiRequest<void>(`/files/${fileId}`, {
    method: 'DELETE',
    accessToken,
  })
}

/**
 * Optimize (images) → presign → PUT to object storage → complete.
 * Bytes never go through Express.
 */
export async function uploadFile(
  accessToken: string,
  input: {
    file: File
    entityType: FileEntityType
    entityId: string
  },
): Promise<CompleteFileResponse> {
  const optimized = await optimizeIfImage(input.file)
  const presign = await presignFile(accessToken, {
    entityType: input.entityType,
    entityId: input.entityId,
    mime: optimized.mime,
    size: optimized.size,
    originalName: optimized.originalName,
  })

  const put = await fetch(presign.uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': optimized.mime,
    },
    body: optimized.blob,
  })

  if (!put.ok) {
    throw new Error(`Upload to storage failed (${put.status})`)
  }

  return completeFile(accessToken, presign.fileId)
}
