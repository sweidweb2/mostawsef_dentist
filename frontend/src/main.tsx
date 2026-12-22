import './index.css'
// Bind auth session → API refresh before any feature requests
import '@/stores/authStore'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { ThemeProvider } from 'next-themes'

import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { queryClient } from '@/lib/query'
import { installGlobalErrorReporting } from '@/services/errorReporter'

import App from './App.tsx'

// Crashes outside React rendering go to the system-error engine (SUPER "System errors" page).
installGlobalErrorReporting()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Client-only SPA: next-themes' inline script never executes here, so mark it as a data
        block to avoid React 19's "script tag while rendering" console error. */}
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      forcedTheme="light"
      enableSystem={false}
      scriptProps={{ type: 'application/json' }}
    >
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <App />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
)
