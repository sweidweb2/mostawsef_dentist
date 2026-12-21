import { type AppConfig, loadConfig } from '../../src/config/index.js'

export const TEST_JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters'
export const TEST_JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters'

/** Ensure JWT secrets exist on process.env (for code paths that call loadConfig() from env). */
export function ensureTestJwtEnv(): void {
  process.env.JWT_ACCESS_SECRET ??= TEST_JWT_ACCESS_SECRET
  process.env.JWT_REFRESH_SECRET ??= TEST_JWT_REFRESH_SECRET
}

export function loadTestConfig(overrides: Partial<NodeJS.ProcessEnv> = {}): AppConfig {
  ensureTestJwtEnv()
  return loadConfig({
    NODE_ENV: 'test',
    PORT: '3000',
    CORS_ORIGINS: 'http://localhost:5173',
    TRUST_PROXY: 'false',
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_EXPIRES_IN: '7d',
    // Most suites exercise open sign-up; first-run-only registration has its own tests.
    ALLOW_PUBLIC_REGISTRATION: 'true',
    ...overrides,
  })
}
