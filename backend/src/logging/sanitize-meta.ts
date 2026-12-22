/**
 * Makes a log `meta` object safe and small before it is stored (activity_logs / error_logs).
 * Secrets are dropped by key name; depth, string length, array length and total size are capped.
 * It is a safety net — callers must still never pass patient data.
 */
const SECRET_KEY = /pass(word)?|token|secret|authorization|cookie|api[-_]?key/i
const MAX_DEPTH = 3
const MAX_STRING = 300
const MAX_ARRAY = 20
const MAX_KEYS = 30
const MAX_JSON_LENGTH = 4000

export type LogMeta = Record<string, unknown>

function clean(value: unknown, depth: number): unknown {
  if (value === null || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value
  }
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof Date) return value.toISOString()
  if (depth >= MAX_DEPTH) return '[depth limit]'
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY).map((item) => clean(item, depth + 1))
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value).slice(0, MAX_KEYS)) {
      if (SECRET_KEY.test(key) || item === undefined) continue
      out[key] = clean(item, depth + 1)
    }
    return out
  }
  return undefined // functions, symbols
}

/** `undefined` when there is nothing worth storing. */
export function sanitizeMeta(meta: LogMeta | null | undefined): LogMeta | undefined {
  if (!meta) return undefined
  const cleaned = clean(meta, 0) as LogMeta
  if (Object.keys(cleaned).length === 0) return undefined
  const json = JSON.stringify(cleaned)
  return json.length > MAX_JSON_LENGTH ? { truncated: true, size: json.length } : cleaned
}
