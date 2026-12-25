import './index.css'
// Bind auth session → API refresh before any feature requests
import '@/stores/authStore'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'

import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { queryClient } from '@/lib/query'
import { applyTheme } from '@/lib/theme'
import { installGlobalErrorReporting } from '@/services/errorReporter'
import { useThemeStore } from '@/stores/themeStore'

import App from './App.tsx'

// Crashes outside React rendering go to the system-error engine (SUPER "System errors" page).
installGlobalErrorReporting()

// The colour theme (Settings → Appearance) is app-wide: keep <html data-theme> in step with it.
applyTheme(useThemeStore.getState().theme)
useThemeStore.subscribe((state) => applyTheme(state.theme))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <App />
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
)
