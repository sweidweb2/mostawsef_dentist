import { z } from 'zod'

/** A row id (cuid) in a path, query or body. */
export const idSchema = z.string().trim().min(1).max(64)

/** `/:id` path params. */
export const idParamsSchema = z.object({ id: idSchema })

export type IdParams = z.infer<typeof idParamsSchema>

/** A wall-clock day, `YYYY-MM-DD`. */
export const isoDateSchema = z.iso.date({ message: 'Date must be YYYY-MM-DD' })

/** Optional text filter of a list query; blank counts as absent. */
export const filterText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined)

/** Optional free text of a body; absent or blank is stored as null. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null))

/** Refinement for PATCH bodies: at least one field must be given. */
export const atLeastOneField = [
  (v: object) => Object.values(v).some((x) => x !== undefined),
  { message: 'At least one field is required' },
] as const
