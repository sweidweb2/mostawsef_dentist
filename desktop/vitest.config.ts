import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Integration tests start a real PostgreSQL (initdb ≈ 5s).
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
})
