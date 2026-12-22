import type { Request, RequestHandler } from 'express'
import type { ZodType } from 'zod'

/**
 * A request after `validate()` ran, typed with the schemas' parsed output, e.g.
 * `Req<{ query: ListDoctorsQuery }>` or `Req<{ params: IdParams; body: UpdateBody }>`.
 * Use it in controllers instead of casting `req.query` / `req.body` / `req.params`.
 */
export type Req<T extends { params?: object; body?: unknown; query?: unknown } = object> = Request<
  T extends { params: infer P } ? P : Record<string, string>,
  unknown,
  T extends { body: infer B } ? B : unknown,
  T extends { query: infer Q } ? Q : unknown
>

type ValidateTarget = {
  body?: ZodType
  query?: ZodType
  params?: ZodType
}

/**
 * `any` request types on purpose: the parsed shapes vary per route, and Express infers one
 * request type for the whole handler chain — controllers declare theirs with `Req<…>`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ValidatedHandler = RequestHandler<any, any, any, any>

function replaceRequestProperty(req: object, key: 'query' | 'params' | 'body', value: unknown) {
  Object.defineProperty(req, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  })
}

/**
 * Zod validation at the HTTP edge. Assigns parsed values back onto the request.
 * Uses defineProperty because Express 5 exposes read-only `query` / `params` getters.
 */
export function validate(schemas: ValidateTarget): ValidatedHandler {
  return (req, _res, next) => {
    try {
      if (schemas.body) {
        replaceRequestProperty(req, 'body', schemas.body.parse(req.body))
      }
      if (schemas.query) {
        replaceRequestProperty(req, 'query', schemas.query.parse(req.query))
      }
      if (schemas.params) {
        replaceRequestProperty(req, 'params', schemas.params.parse(req.params))
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}
