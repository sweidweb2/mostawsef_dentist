import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import { RequireAuth, RequireRole } from '@/components/auth'
import { ErrorBoundary } from '@/components/errors/ErrorBoundary'
import { LoginPage } from '@/features/auth/LoginPage'
import { HomePage } from '@/features/home/HomePage'
import { homePathForRole } from '@/lib/homePath'

// Route-level code splitting: login/home ship in the entry chunk; everything else loads on
// first visit, so the start-up bundle stays small as feature screens are added.
const RegisterPage = lazy(() =>
  import('@/features/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })),
)
const NotFoundPage = lazy(() =>
  import('@/features/errors/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),
)
const UnexpectedErrorPage = lazy(() =>
  import('@/features/errors/UnexpectedErrorPage').then((m) => ({
    default: m.UnexpectedErrorPage,
  })),
)
const ActivityLogsPage = lazy(() =>
  import('@/features/panels/ActivityLogsPage').then((m) => ({ default: m.ActivityLogsPage })),
)
const ErrorLogsPage = lazy(() =>
  import('@/features/panels/ErrorLogsPage').then((m) => ({ default: m.ErrorLogsPage })),
)
const PanelHomePage = lazy(() =>
  import('@/features/panels/PanelHomePage').then((m) => ({ default: m.PanelHomePage })),
)
const SuperPanelLayout = lazy(() =>
  import('@/features/panels/PanelLayouts').then((m) => ({ default: m.SuperPanelLayout })),
)
const AdminPanelLayout = lazy(() =>
  import('@/features/panels/PanelLayouts').then((m) => ({ default: m.AdminPanelLayout })),
)
import type { AuthRole } from '@/services/auth'
import { useAuthStore } from '@/stores/authStore'

function hasPanel(role: AuthRole | null | undefined): boolean {
  return role === 'SUPER' || role === 'ADMIN'
}

/** `/` — panel roles go to their shell; everyone else (incl. guests) sees Home. */
function RootHome() {
  const role = useAuthStore((s) => s.user?.role)
  if (hasPanel(role)) {
    return <Navigate to={homePathForRole(role)} replace />
  }
  return <HomePage />
}

function App() {
  return (
    <BrowserRouter>
      <ErrorBoundary>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/" element={<RootHome />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/500" element={<UnexpectedErrorPage />} />

            <Route
              path="/super"
              element={
                <RequireAuth>
                  <RequireRole roles={['SUPER']} fallbackTo="/">
                    <SuperPanelLayout />
                  </RequireRole>
                </RequireAuth>
              }
            >
              <Route
                index
                element={
                  <PanelHomePage
                    title="Super home"
                    description="Platform oversight — activity and error logs."
                  />
                }
              />
              <Route path="activity" element={<ActivityLogsPage />} />
              <Route path="errors" element={<ErrorLogsPage />} />
            </Route>

            <Route
              path="/admin"
              element={
                <RequireAuth>
                  <RequireRole roles={['ADMIN']} fallbackTo="/">
                    <AdminPanelLayout />
                  </RequireRole>
                </RequireAuth>
              }
            >
              <Route
                index
                element={
                  <PanelHomePage title="Admin home" description="Admin tools will land here." />
                }
              />
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  )
}

export default App
