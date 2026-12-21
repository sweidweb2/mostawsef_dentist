import type { AuthActor } from '../../authz/index.js'
import { assertSelfOrAdmin, isAdmin } from '../../authz/index.js'
import { forbidden } from '../../errors/app-error.js'
import type { FileEntityTypeName } from './files.schema.js'

/**
 * Entity attachment authz — ownership/role on the entity, not possession of the key.
 */
export async function assertCanAttachToEntity(
  actor: AuthActor,
  entityType: FileEntityTypeName,
  entityId: string,
): Promise<void> {
  // Add a case per new attachable entity type (load the entity, then check ownership/role).
  switch (entityType) {
    case 'USER':
      assertSelfOrAdmin(actor, entityId)
      return
    default:
      throw forbidden('Unknown file entity type')
  }
}

export function assertCanCompleteUpload(actor: AuthActor, uploadedById: string): void {
  if (isAdmin(actor.roles)) {
    return
  }
  if (actor.id !== uploadedById) {
    throw forbidden('Only the uploader can complete this upload')
  }
}
