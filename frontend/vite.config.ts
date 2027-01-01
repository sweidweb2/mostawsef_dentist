import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const dirname = import.meta.dirname

// Libraries every screen needs, in their own chunks: the app's own code stays small, and a
// release that only changes app code leaves these files (and their cache) untouched.
const vendorChunks = [
  {
    name: 'react',
    test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/,
  },
  { name: 'ui', test: /node_modules[\\/](@base-ui|@floating-ui|lucide-react|sonner)[\\/]/ },
  { name: 'data', test: /node_modules[\\/](@tanstack|zod|zustand)[\\/]/ },
  { name: 'dates', test: /node_modules[\\/](date-fns|temporal-polyfill)[\\/]/ },
]

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      // API contract shared with the backend (see shared/README.md).
      '@shared': path.resolve(dirname, '../shared/src'),
      '@': path.resolve(dirname, './src'),
    },
  },
  build: {
    rolldownOptions: {
      output: { codeSplitting: { groups: vendorChunks } },
    },
  },
  // The dev server may serve the shared contract from outside the frontend folder.
  server: {
    fs: { allow: [dirname, path.resolve(dirname, '../shared')] },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/unit/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['tests/e2e/**', 'node_modules/**'],
  },
})
