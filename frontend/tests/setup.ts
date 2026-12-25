import '@testing-library/jest-dom/vitest'

import { cleanup, configure } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

// Pages are lazy routes: their first import under jsdom can take over the default 1 s when the
// whole suite runs in parallel (CI), which made `findBy*` fail at random. Wait up to 5 s.
configure({ asyncUtilTimeout: 5_000 })

// Vitest runs without globals, so Testing Library can't register its auto-cleanup:
// unmount rendered trees between tests ourselves.
afterEach(() => {
  cleanup()
})

// jsdom has no matchMedia; the shadcn sidebar's `useIsMobile` needs it (jsdom width = desktop).
if (!window.matchMedia) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
}
