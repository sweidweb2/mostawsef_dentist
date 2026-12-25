import path from 'node:path'
import { z } from 'zod'

const nodeEnvSchema = z.enum(['development', 'test', 'staging', 'production'])

const baseEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema.default('development'),
  APP_NAME: z.string().trim().min(1).default('my-app-api'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().trim().min(1).optional(),
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  DATABASE_URL: z.string().min(1).optional(),
  JWT_ACCESS_SECRET: z.string().min(1).optional(),
  JWT_REFRESH_SECRET: z.string().min(1).optional(),
  JWT_ACCESS_EXPIRES_IN: z.string().min(1).default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().min(1).default('7d'),
  JSON_BODY_LIMIT: z.string().min(1).default('100kb'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(3000),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  AUTH_REFRESH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  ALLOW_PUBLIC_REGISTRATION: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  ALLOWED_HOSTS: z.string().trim().optional(),
  LOCAL_ACCESS_TOKEN: z.string().trim().min(32).optional(),
  ALLOW_PUBLIC_CLINIC: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  LOG_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  STATIC_DIR: z.string().trim().min(1).optional(),
  BACKUP_DIR: z.string().trim().min(1).optional(),
  INTERNAL_TOKEN: z.string().trim().min(32).optional(),
})

export type AppConfig = {
  env: z.infer<typeof nodeEnvSchema>
  /** Service name used in logs (APP_NAME). */
  appName: string
  port: number
  /** Bind address (HOST). Unset = all interfaces; the desktop app uses 127.0.0.1. */
  host?: string
  corsOrigins: string[]
  trustProxy: boolean
  databaseUrl?: string
  jwtAccessSecret?: string
  jwtRefreshSecret?: string
  jwtAccessExpiresIn: string
  jwtRefreshExpiresIn: string
  jsonBodyLimit: string
  rateLimitWindowMs: number
  rateLimitMax: number
  authRateLimitWindowMs: number
  authRateLimitMax: number
  /** Limit for /auth/refresh + /auth/logout (same window) — separate so routine refreshes never lock out logins. */
  authRefreshRateLimitMax: number
  /**
   * false (default): /auth/register only works while there are no users and creates the first
   * SUPER account (first-run setup). true: anyone may self-register as USER.
   */
  allowPublicRegistration: boolean
  /** Host header allowlist (`host:port`, lowercase). Empty = no check. Desktop sets it (DNS-rebinding guard). */
  allowedHosts: string[]
  /**
   * Desktop only: per-launch secret the shell sets as a cookie on its window. When set, `/api/*`
   * (except health) requires it, so other local processes can't reach the unauthenticated
   * clinic routes. Unset (web/dev) = no check.
   */
  localAccessToken?: string
  /**
   * Opt-in to serving the sign-in-free clinic routes without `LOCAL_ACCESS_TOKEN` in staging or
   * production. Off by default: such a server refuses to start, so patient data is never exposed
   * by accident. Development and tests are always allowed.
   */
  allowPublicClinic: boolean
  /** Activity/error logs and expired refresh tokens older than this are deleted daily. */
  logRetentionDays: number
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent'
  /** Optional built frontend to serve (SPA fallback) — used by the desktop app. */
  staticDir?: string
  /**
   * Folder for backup files (absolute). Desktop: `<userData>/backups`. Development falls back to
   * `./backups` (the backend folder); elsewhere unset = backups are disabled.
   */
  backupDir?: string
  /**
   * Desktop only: per-launch secret the Electron main process sends (`x-internal-token`) to ask
   * for an automatic backup when the app closes. Never given to the web page. Unset = route off.
   */
  internalToken?: string
  /**
   * Backup folders may be chosen from the (sign-in-free) clinic Settings only where the API runs on
   * the clinic's own PC: the desktop app (local access token) or development. A server never lets
   * a public page pick where files are written.
   */
  backupSettingsEditable: boolean
}

function parseCorsOrigins(raw: string | undefined, env: AppConfig['env']): string[] {
  const fallback = 'http://localhost:5173'

  if (env === 'production' || env === 'staging') {
    if (!raw || raw.trim().length === 0) {
      throw new Error('CORS_ORIGINS is required when NODE_ENV is staging or production')
    }
  }

  const value = (raw && raw.trim().length > 0 ? raw : fallback)
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  if (value.length === 0) {
    throw new Error('CORS_ORIGINS must include at least one origin')
  }

  if (value.includes('*')) {
    throw new Error('CORS_ORIGINS must not use "*" (credentials-safe allowlist only)')
  }

  return value
}

function parseAllowedHosts(raw: string | undefined): string[] {
  if (!raw) return []
  return raw
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean)
}

function resolveBackupDir(raw: string | undefined, env: AppConfig['env']): string | undefined {
  if (raw) return path.resolve(raw)
  return env === 'development' ? path.resolve('backups') : undefined
}

const MIN_SECRET_LENGTH = 32

/** Staging/production must never boot with missing, short, placeholder, or shared JWT secrets. */
function assertStrongJwtSecrets(
  env: AppConfig['env'],
  accessSecret: string | undefined,
  refreshSecret: string | undefined,
): void {
  if (env !== 'production' && env !== 'staging') return

  for (const [name, value] of [
    ['JWT_ACCESS_SECRET', accessSecret],
    ['JWT_REFRESH_SECRET', refreshSecret],
  ] as const) {
    if (!value || value.length < MIN_SECRET_LENGTH) {
      throw new Error(`${name} must be set to at least ${MIN_SECRET_LENGTH} characters in ${env}`)
    }
    if (/change_?me/i.test(value)) {
      throw new Error(`${name} still holds a placeholder value`)
    }
  }
  if (accessSecret === refreshSecret) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different')
  }
}

/**
 * The clinic routes (patients, appointments, works…) have no sign-in: on the desktop app only the
 * app window may call them (`LOCAL_ACCESS_TOKEN`). A staging/production server without that guard
 * would serve every patient record to anyone who reaches it, so it refuses to start unless
 * `ALLOW_PUBLIC_CLINIC=true` says so on purpose.
 */
function assertClinicProtected(
  env: AppConfig['env'],
  localAccessToken: string | undefined,
  allowPublicClinic: boolean,
): void {
  if (env !== 'production' && env !== 'staging') return
  if (localAccessToken || allowPublicClinic) return
  throw new Error(
    `LOCAL_ACCESS_TOKEN is required in ${env}: the clinic routes have no sign-in. ` +
      'Set ALLOW_PUBLIC_CLINIC=true only if the API is unreachable from untrusted networks.',
  )
}

/**
 * Load and validate env once. Call from server entry / createApp — not from domain code.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = baseEnvSchema.safeParse(env)

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ')
    throw new Error(`Invalid configuration: ${details}`)
  }

  const data = parsed.data
  assertStrongJwtSecrets(data.NODE_ENV, data.JWT_ACCESS_SECRET, data.JWT_REFRESH_SECRET)
  assertClinicProtected(data.NODE_ENV, data.LOCAL_ACCESS_TOKEN, data.ALLOW_PUBLIC_CLINIC)

  return {
    env: data.NODE_ENV,
    appName: data.APP_NAME,
    port: data.PORT,
    host: data.HOST,
    corsOrigins: parseCorsOrigins(env.CORS_ORIGINS, data.NODE_ENV),
    trustProxy: data.TRUST_PROXY,
    databaseUrl: data.DATABASE_URL,
    jwtAccessSecret: data.JWT_ACCESS_SECRET,
    jwtRefreshSecret: data.JWT_REFRESH_SECRET,
    jwtAccessExpiresIn: data.JWT_ACCESS_EXPIRES_IN,
    jwtRefreshExpiresIn: data.JWT_REFRESH_EXPIRES_IN,
    jsonBodyLimit: data.JSON_BODY_LIMIT,
    rateLimitWindowMs: data.RATE_LIMIT_WINDOW_MS,
    rateLimitMax: data.RATE_LIMIT_MAX,
    authRateLimitWindowMs: data.AUTH_RATE_LIMIT_WINDOW_MS,
    authRateLimitMax: data.AUTH_RATE_LIMIT_MAX,
    authRefreshRateLimitMax: data.AUTH_REFRESH_RATE_LIMIT_MAX,
    allowPublicRegistration: data.ALLOW_PUBLIC_REGISTRATION,
    allowedHosts: parseAllowedHosts(data.ALLOWED_HOSTS),
    localAccessToken: data.LOCAL_ACCESS_TOKEN,
    allowPublicClinic: data.ALLOW_PUBLIC_CLINIC,
    logRetentionDays: data.LOG_RETENTION_DAYS,
    logLevel: data.LOG_LEVEL,
    staticDir: data.STATIC_DIR,
    backupDir: resolveBackupDir(data.BACKUP_DIR, data.NODE_ENV),
    internalToken: data.INTERNAL_TOKEN,
    backupSettingsEditable:
      Boolean(data.LOCAL_ACCESS_TOKEN) ||
      data.NODE_ENV === 'development' ||
      data.NODE_ENV === 'test',
  }
}

export function requireJwtSecrets(config: AppConfig): {
  accessSecret: string
  refreshSecret: string
} {
  if (!config.jwtAccessSecret || !config.jwtRefreshSecret) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET are required for authentication')
  }
  return {
    accessSecret: config.jwtAccessSecret,
    refreshSecret: config.jwtRefreshSecret,
  }
}
